import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  applyWheelOrbit,
  classifyWheelGesture,
  computePannedViewport,
  computeZoomedViewportAtPoint,
  createWheelGestureLatch,
  normalizeWheelDeltas,
} from '../src/utils/canvasWheelGesture.ts';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('classifyWheelGesture separates Windows trackpad pinch, mouse notches, and two-finger swipes', () => {
  assert.equal(classifyWheelGesture({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false }), 'ignore');
  // Precision Touchpad pinch emits ctrlKey + pixel delta.
  assert.equal(classifyWheelGesture({ deltaX: 0, deltaY: -12.5, deltaMode: 0, ctrlKey: true }), 'zoom');
  // Classic Windows mouse wheel notches (100/120 px or line mode).
  assert.equal(classifyWheelGesture({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false }), 'zoom');
  assert.equal(classifyWheelGesture({ deltaX: 0, deltaY: -120, deltaMode: 0, ctrlKey: false }), 'zoom');
  assert.equal(classifyWheelGesture({ deltaX: 0, deltaY: 3, deltaMode: 1, ctrlKey: false }), 'zoom');
  // Smooth trackpad two-finger swipe in any direction.
  assert.equal(classifyWheelGesture({ deltaX: 0, deltaY: 18, deltaMode: 0, ctrlKey: false }), 'pan-or-orbit');
  assert.equal(classifyWheelGesture({ deltaX: -14, deltaY: 6, deltaMode: 0, ctrlKey: false }), 'pan-or-orbit');
  // Shift+wheel always pans/orbits horizontally.
  assert.equal(classifyWheelGesture({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false, shiftKey: true }), 'pan-or-orbit');
});

test('createWheelGestureLatch keeps a vertical trackpad swipe latched past an accidental 100px sample', () => {
  const latch = createWheelGestureLatch(180);
  assert.equal(latch.classify({ deltaX: 0, deltaY: 22, deltaMode: 0, ctrlKey: false }, 1000), 'pan-or-orbit');
  assert.equal(latch.classify({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false }, 1050), 'pan-or-orbit');
  // Explicit pinch breaks the latch immediately.
  assert.equal(latch.classify({ deltaX: 0, deltaY: -8, deltaMode: 0, ctrlKey: true }, 1070), 'zoom');
  // After the latch window expires, a classic notch zooms again.
  assert.equal(latch.classify({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false }, 1400), 'zoom');
});

test('normalizeWheelDeltas handles Shift+wheel axis swap, line units, clamping, and pinch flag', () => {
  assert.deepEqual(
    normalizeWheelDeltas({ deltaX: 0, deltaY: 100, deltaMode: 0, ctrlKey: false, shiftKey: true }),
    { dx: 100, dy: 0, isPinch: false },
  );
  assert.deepEqual(
    normalizeWheelDeltas({ deltaX: 0, deltaY: -10, deltaMode: 0, ctrlKey: true }),
    { dx: 0, dy: -10, isPinch: true },
  );
  assert.deepEqual(
    normalizeWheelDeltas({ deltaX: 50, deltaY: -50, deltaMode: 1, ctrlKey: false }),
    { dx: 240, dy: -240, isPinch: false },
  );
});

test('computeZoomedViewportAtPoint preserves focal world coordinate and aspect ratio', () => {
  const vp = { xMin: -10, xMax: 10, yMin: -5, yMax: 5 };
  const rx = 0.25;
  const ry = 0.7;
  const anchorX = vp.xMin + rx * (vp.xMax - vp.xMin);
  const anchorY = vp.yMax - ry * (vp.yMax - vp.yMin);
  const next = computeZoomedViewportAtPoint(vp, -80, rx, ry, { isPinch: true, minSpan: 0.05, maxSpan: 200000 });
  const nextAnchorX = next.xMin + rx * (next.xMax - next.xMin);
  const nextAnchorY = next.yMax - ry * (next.yMax - next.yMin);
  assert.ok(Math.abs(nextAnchorX - anchorX) < 1e-9);
  assert.ok(Math.abs(nextAnchorY - anchorY) < 1e-9);
  assert.ok(Math.abs((next.xMax - next.xMin) / (next.yMax - next.yMin) - 2) < 1e-9);
  assert.ok(next.xMax - next.xMin < vp.xMax - vp.xMin);
});

test('computePannedViewport and applyWheelOrbit follow natural Windows trackpad direction', () => {
  const panned = computePannedViewport({ xMin: -10, xMax: 10, yMin: -5, yMax: 5 }, 100, 50, 1000, 500);
  assert.equal(panned.xMin, -8);
  assert.equal(panned.xMax, 12);
  assert.equal(panned.yMin, -6);
  assert.equal(panned.yMax, 4);

  const orbitedRight = applyWheelOrbit({ yaw: 0.5, pitch: 0.2 }, -100, 0, 1.45);
  assert.ok(orbitedRight.yaw < 0.5);
  const clampedUp = applyWheelOrbit({ yaw: 0, pitch: 1.4 }, 0, -500, 1.45);
  assert.equal(clampedUp.pitch, 1.45);
});

test('2D and 3D canvases prevent browser scroll interference and harden 3D orbit drag', () => {
  const canvas3d = read('src/components/mathboard3d/MathBoard3DCanvas.tsx');
  assert.match(canvas3d, /touch-none overscroll-none/);
  assert.match(canvas3d, /startWindowDragListeners\(\)/);
  assert.match(canvas3d, /pointerType === 'mouse' && buttons === 0/);
  assert.match(canvas3d, /applyWheelOrbit/);

  const view3d = read('src/components/mathboard3d/MathBoard3DView.tsx');
  assert.match(view3d, /touch-none overscroll-none/);

  const canvas2d = read('src/components/mathboard/MathBoardCanvas.tsx');
  assert.match(canvas2d, /touch-none overscroll-none/);

  const engine2d = read('src/utils/mathboard/engine.ts');
  assert.match(engine2d, /overscroll-behavior:none/);
  assert.match(engine2d, /addEventListener\('wheel', this\.handleWheel, \{ passive: false, capture: true \}\)/);
  assert.match(engine2d, /removeEventListener\('wheel', this\.handleWheel, \{ capture: true \}\)/);
});

test('canvas and mindmap render interactive pannable/zoomable minimaps with desktop default and toggle', () => {
  const canvas = read('src/components/CanvasWorkspace.tsx');
  assert.match(canvas, /!getViewportProfile\(\)\.isCompact/);
  assert.match(canvas, /<MiniMap[\s\S]*?pannable[\s\S]*?zoomable[\s\S]*?ariaLabel="画布缩略图导航"/);

  const mindmap = read('src/components/MindmapView.tsx');
  assert.match(mindmap, /!getViewportProfile\(\)\.isCompact/);
  assert.match(mindmap, /<MiniMap[\s\S]*?pannable[\s\S]*?zoomable[\s\S]*?ariaLabel="思维导图缩略图导航"/);
  assert.match(mindmap, /onNodesChange=\{onNodesChange\}/);
  assert.match(mindmap, /change\.type === 'dimensions'/);
  assert.match(mindmap, /case 'mindmap:toggle-minimap':/);

  const mmToolbar = read('src/components/mindmap/MindmapToolbar.tsx');
  assert.match(mmToolbar, /data-testid="mm-minimap-toggle"/);
  assert.match(read('src/components/mindmap/useMindmapShortcuts.ts'), /lower === 'm' && onToggleMiniMap/);
  assert.match(read('src/components/contextmenu/stageMenuBus.ts'), /mindmap:toggle-minimap/);
});
