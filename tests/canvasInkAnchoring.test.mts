import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { inkToScreenPoint, safeInkZoom, screenToInkPoint } from '../src/components/ink/inkViewport.ts';
import { buildSmoothPath } from '../src/components/ink/inkGeometry.ts';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('screenToInkPoint and inkToScreenPoint invert ReactFlow pan and zoom exactly', () => {
  const vp = { x: -120, y: 80, zoom: 1.5 };
  const world = screenToInkPoint(330, 230, vp);
  assert.equal(world.x, 300);
  assert.equal(world.y, 100);
  const back = inkToScreenPoint(world.x, world.y, vp);
  assert.equal(back.x, 330);
  assert.equal(back.y, 230);

  // Without a viewport (e.g. PDF page overlay), coordinates stay 1:1.
  assert.deepEqual(screenToInkPoint(42, 99, null), { x: 42, y: 99 });
  assert.equal(safeInkZoom({ x: 0, y: 0, zoom: 0 }), 1);
  assert.equal(safeInkZoom({ x: 0, y: 0, zoom: Number.NaN }), 1);
  assert.equal(safeInkZoom(vp), 1.5);
});

test('single-point tap renders a visible dot path', () => {
  assert.match(buildSmoothPath([[12, 34, 0.5]]), /^M 12 34 L 12\.1 34\.1$/);
});

test('Canvas ink layer anchors to ReactFlow viewport, commits on lost capture, and activates pens cleanly', () => {
  const overlays = read('src/components/canvas/CanvasOverlays.tsx');
  assert.match(overlays, /import \{ useViewport \} from '@xyflow\/react';/);
  assert.match(overlays, /const viewport = useViewport\(\);/);
  assert.match(overlays, /viewport=\{viewport\}/);

  const svg = read('src/components/ink/InkSvgOverlay.tsx');
  assert.match(svg, /data-testid="ink-viewport-layer"/);
  assert.match(svg, /transform=\{`translate\(\$\{viewport\.x\} \$\{viewport\.y\}\) scale\(\$\{safeInkZoom\(viewport\)\}\)`\}/);
  assert.match(svg, /onLostPointerCapture=\{handleLostPointerCapture\}/);

  const drawing = read('src/components/ink/useInkDrawing.ts');
  assert.match(drawing, /screenToInkPoint\(sx, sy, viewportRef\.current\)/);
  assert.match(drawing, /radiusPx: config\.eraser\.radiusPx \/ zoom/);
  assert.match(drawing, /if \(stroke\.points\.length >= 1\) onChangeStrokes\(\[\.\.\.strokes, stroke\]\);/);
  assert.match(drawing, /const handleLostPointerCapture = [\s\S]{0,120}?commitGesture\(\);/);

  const ballpoint = read('src/components/ink/InkBallpointPopover.tsx');
  assert.match(ballpoint, /if \(!active\) \{\s+e\.preventDefault\(\);/);
  const highlighter = read('src/components/ink/InkHighlighterPopover.tsx');
  assert.match(highlighter, /if \(!active\) \{\s+e\.preventDefault\(\);/);
  const eraser = read('src/components/ink/InkEraserPopover.tsx');
  assert.match(eraser, /if \(!active\) \{\s+e\.preventDefault\(\);/);
  const shape = read('src/components/ink/InkShapePopover.tsx');
  assert.match(shape, /if \(!active\) \{\s+e\.preventDefault\(\);/);
  // pointerdown notifies open ink popovers so they dismiss immediately when drawing starts.
  assert.match(drawing, /notifyInkDrawStart\(\);/);
  const toolbar = read('src/components/canvas/CanvasToolbar.tsx');
  assert.match(toolbar, /onInkDrawStart\(\(\) => setOpen\(false\)\)/);
});
