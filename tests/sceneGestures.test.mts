import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (relative: string) => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

test('2D board enables touch pan in select mode and two-finger pan in drawing modes without disabling pinch', () => {
  const engine = read('../src/utils/mathboard/engine.ts');
  assert.match(engine, /pan: \{\s+enabled: this\.interactive,\s+needShift: false,\s+needTwoFingers: this\.tool !== 'select',\s+\},\s+zoom: \{ enabled: this\.interactive, wheel: this\.interactive, needShift: false, pinch: this\.interactive,/);
  assert.match(engine, /board\.setAttribute\?\.\(\{\s+pan: \{\s+enabled: this\.interactive,\s+needShift: false,\s+needTwoFingers: this\.tool !== 'select',\s+\},\s+\}\);/);
  // Tool switching remains in place and must not rebuild the JSXGraph board.
  assert.match(engine, /this\.tool = tool;\s+this\.opts\.tool = tool;\s+this\.applyToolMode\(\);/);
  assert.doesNotMatch(engine.slice(engine.indexOf('private applyToolMode(): void {'), engine.indexOf('setSurfaceClick =')), /this\.rebuild\(/);
});

test('canvas and mindmap explicitly keep pane-drag pan, pinch zoom, and wheel zoom enabled', () => {
  for (const [file, component] of [
    ['../src/components/CanvasWorkspace.tsx', '<ReactFlow'],
    ['../src/components/MindmapView.tsx', '<ReactFlow'],
  ]) {
    const source = read(file);
    const start = source.indexOf(component);
    assert.ok(start >= 0, `${file} must render ReactFlow`);
    const flow = source.slice(start, source.indexOf(`</ReactFlow>`, start));
    assert.match(flow, /^\s*panOnDrag\s*$/m);
    assert.match(flow, /^\s*zoomOnPinch\s*$/m);
    assert.match(flow, /^\s*zoomOnScroll\s*$/m);
    // No stage-level interactive=false override or touch-action:auto is present.
    assert.doesNotMatch(flow, /panOnDrag=\{false\}|zoomOnPinch=\{false\}|nodesConnectable/);
    assert.match(source, /import '@xyflow\/react\/dist\/style\.css';/);
  }
  const mindmap = read('../src/components/MindmapView.tsx');
  assert.match(mindmap, /panOnDrag\s+zoomOnPinch\s+zoomOnScroll\s+minZoom=\{0\.35\}\s+maxZoom=\{2\}/);
});

test('2D custom label/slider drags ignore a second pointer and roll back when it starts a pinch', () => {
  const engine = read('../src/utils/mathboard/engine.ts');
  assert.match(engine, /private labelDragPointerId: number \| null = null;/);
  assert.match(engine, /private sliderPositionDragPointerId: number \| null = null;/);
  assert.match(engine, /private eventPointerId\(evt\?: Event \| null\): number \| null \{/);
  assert.match(engine, /const ownsLabelDrag = pointerId === null \|\| pointerId === this\.labelDragPointerId;/);
  assert.match(engine, /const ownsSliderDrag = pointerId === null \|\| pointerId === this\.sliderPositionDragPointerId;/);
  assert.match(engine, /if \(evt\.type === 'pointerdown' && \(evt as PointerEvent\)\.isPrimary === false\) \{\s+if \(this\.labelDrag\) this\.finishLabelDrag\(false\);\s+if \(this\.sliderPositionDrag\) this\.cancelSliderPositionDrag\(\);/);
  assert.match(engine, /private cancelSliderPositionDrag\(\): void \{[\s\S]*?p1\?\.moveTo\?\.\(\[drag\.startX, drag\.startY\]\);[\s\S]*?p2\?\.moveTo\?\.\(\[drag\.startX \+ drag\.width, drag\.startY\]\);/);
  assert.match(engine, /if \(pointerId !== null && pointerId !== this\.labelDragPointerId\) return;/);
  assert.match(engine, /if \(pointerId !== null && pointerId !== this\.sliderPositionDragPointerId\) return;/);
});

test('interactive hints disclose pinch and two-finger pan without claiming desktop-only input', () => {
  assert.match(read('../src/components/mathboard3d/MathBoard3DView.tsx'), /拖动旋转 · 双指缩放 · 滚轮缩放/);
  assert.match(read('../src/components/mathboard3d/MathBoard3DCanvas.tsx'), /aria-label="3D 数学画板：拖动旋转视图，双指或滚轮缩放"/);
  assert.match(read('../src/components/MathBoardView.tsx'), /双指平移 · 捏合或滚轮缩放/);
});

test('3D canvas settles orbit, pinch, and label drags when WebView revokes pointer capture', () => {
  const canvas = read('../src/components/mathboard3d/MathBoard3DCanvas.tsx');
  assert.match(canvas, /const handleLostPointerCapture = useCallback\(\(event: ReactPointerEvent<SVGSVGElement>\) => \{/);
  assert.match(canvas, /if \(labelGestureRef\.current\?\.pointerId === event\.pointerId\) finishLabelGesture\(event, true\);/);
  assert.match(canvas, /else if \(pinchRef\.current\?\.pointers\.includes\(event\.pointerId\)\) finishPinch\(event, true\);/);
  assert.match(canvas, /else if \(gestureRef\.current\?\.pointerId === event\.pointerId\) finishGesture\(event, true\);/);
  assert.match(canvas, /onLostPointerCapture=\{interactive \? handleLostPointerCapture : undefined\}/);
});
