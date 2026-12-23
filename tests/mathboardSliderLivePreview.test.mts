import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('graph slider drag previews both 2D and 3D geometry live without per-move document commits', () => {
  const compact = read('src/components/mathboard/CompactRangeSlider.tsx');
  const card = read('src/components/mathboard/SliderControlCard.tsx');
  const dock = read('src/components/mathboard/GraphSlidersDock.tsx');
  assert.match(compact, /fullTrackHit\?: boolean;/);
  assert.match(compact, /if \(!fullTrackHit && !onKnob\) return;/);
  assert.match(compact, /grabOffset: onKnob \? x - thumbX : 0/);
  assert.match(compact, /if \(fullTrackHit && !onKnob\) emitForClientX\(event\.clientX\);/);
  assert.match(compact, /onDragCancel\?: \(\) => void;/);
  assert.match(compact, /onPointerCancel=\{\(event\) => finishDrag\(event, false, true\)\}/);
  // Slow/small touches must not turn into Android long-press app menus.
  assert.match(compact, /onContextMenu=\{\(event\) => \{[\s\S]{0,420}?event\.preventDefault\(\);[\s\S]{0,300}?event\.stopPropagation\(\);/);
  const contextMenu = read('src/components/contextmenu/useAppContextMenuController.ts');
  assert.match(contextMenu, /if \(target\.closest\('\[data-mb-graph-sliders\]'\)\) \{\s+e\.preventDefault\(\);\s+return;/);
  assert.match(dock, /fullTrackHit\s*$/m);
  assert.match(dock, /onPreview=\{onPreview \? \(value\) => onPreview\(slider\.id, value\) : undefined\}/);
  assert.match(card, /const previewValue = \(next: number\) => \{\s+previewingRef\.current = true;\s+showPreview\(next\);\s+onPreview\?\.\(next\);/);
  assert.match(card, /onChange=\{previewValue\}/);
  assert.match(card, /onDragCancel=\{cancelPreview\}/);
  assert.match(card, /onCommit\(normalized\);\s+if \(wasPreviewing\) onPreviewEnd\?\.\(\);/);

  const view = read('src/components/MathBoardView.tsx');
  const canvas = read('src/components/mathboard/MathBoardCanvas.tsx');
  assert.match(view, /const \[previewSlider, setPreviewSlider\] = useState<\{ id: string; value: number \} \| null>\(null\);/);
  assert.match(view, /return matched \? \{ \.\.\.spec, objects \} : null;/);
  assert.match(view, /previewSpec=\{previewSpec\}/);
  assert.match(view, /onPreview=\{\(id, value\) => setPreviewSlider\(\{ id, value \}\)\}/);
  assert.match(view, /onCommit=\{\(id, value\) => \{\s+setPreviewSlider\(null\);/);
  assert.match(canvas, /previewSpec\?: MathBoardSpec \| null;/);
  assert.match(canvas, /if \(previewingRef\.current\) return;/);
  assert.match(canvas, /previewingRef\.current = previewSpec !== null;\s+engineRef\.current\?\.setSpec\(previewSpec \?\? spec\);\s+previewingRef\.current = false;/);

  const view3d = read('src/components/mathboard3d/MathBoard3DView.tsx');
  const canvas3d = read('src/components/mathboard3d/MathBoard3DCanvas.tsx');
  assert.match(view3d, /if \(object\.id !== previewSlider\.id \|\| object\.kind !== 'slider3d'\) return object;/);
  assert.match(view3d, /return matched \? \{ \.\.\.scene, objects \} : null;/);
  assert.match(view3d, /previewScene=\{previewScene\}/);
  assert.match(view3d, /onPreview=\{\(id, value\) => setPreviewSlider\(\{ id, value \}\)\}/);
  assert.match(canvas3d, /previewScene\?: MathBoard3DScene \| null;/);
  assert.match(canvas3d, /const visualScene = previewScene \?\? scene;\s+const base = override \? \{ \.\.\.visualScene, view: override \} : visualScene;/);
  assert.match(canvas3d, /\[scene, previewScene, override, labelPreview\]/);
  // Adopt only the controlled scene before paint, even when a wheel preview is active.
  assert.match(canvas3d, /useLayoutEffect\(\(\) => \{\s+sceneRef\.current = scene;[\s\S]*?\}, \[scene, applyOverride, clearWheelPending\]\);/);
  assert.deepEqual([...canvas3d.matchAll(/sceneRef\.current\s*=\s*([^;]+);/g)].map(([, value]) => value).sort(), ['next', 'scene']);
});
