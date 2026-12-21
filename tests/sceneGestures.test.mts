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
