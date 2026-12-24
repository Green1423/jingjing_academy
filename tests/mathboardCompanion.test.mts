import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { resolveMathBoardCompanionTarget } from '../src/utils/mathboardCompanion.ts';

test('3D companion uses drawable 3D objects and never treats a hidden slider as the only anchor', () => {
  const spec = {
    objects: [{ id: 'flat-point', kind: 'point' }],
    scene3d: { objects: [
      { id: 'O', kind: 'point3d' },
      { id: 'sph', kind: 'sphere3d' },
      { id: 'sl', kind: 'slider3d' },
      { id: 'pending', kind: 'unresolved' },
    ] },
  };
  assert.equal(resolveMathBoardCompanionTarget(spec, true, null), 'sph');
  assert.equal(resolveMathBoardCompanionTarget(spec, true, 'O'), 'O');
  // A stale 2D focus id after AI dimension switching must not hide the whale.
  assert.equal(resolveMathBoardCompanionTarget(spec, true, 'flat-point'), 'sph');
  assert.equal(resolveMathBoardCompanionTarget(spec, true, 'sl'), 'sph');
  // 2D behavior keeps its existing last-object fallback and valid focus.
  assert.equal(resolveMathBoardCompanionTarget(spec, false, null), 'flat-point');
  assert.equal(resolveMathBoardCompanionTarget(spec, false, 'flat-point'), 'flat-point');
  assert.equal(resolveMathBoardCompanionTarget({ objects: [] }, true, null), null);
  assert.equal(resolveMathBoardCompanionTarget(spec, true, 'deleted-id'), 'sph');
});

test('3D companion overlay is rendered inside visible 3D workspace and anchored to its own shell', () => {
  const source = fs.readFileSync(new URL('../src/components/MathBoardView.tsx', import.meta.url), 'utf8');
  assert.match(source, /const threeDShellRef = useRef<HTMLDivElement>\(null\)/);
  assert.match(source, /const shell = is3D \? threeDShellRef\.current : boardShellRef\.current/);
  assert.match(source, /ref=\{threeDShellRef\}[\s\S]{0,180}relative flex-1/);
  assert.match(source, /\{is3D && companionOverlay\}/);
  assert.match(source, /\{!is3D && companionOverlay\}/);
  assert.match(source, /data-companion-dimension=\{is3D \? '3d' : '2d'\}/);
});
