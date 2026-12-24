import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fitSlideEditor } from '../src/components/slide/useSlideCanvasScale.ts';

const read = (name: string) => readFileSync(new URL('../src/components/' + name, import.meta.url), 'utf8');
const editor = read('SlideEditorView.tsx');

test('detached or hidden slide hosts never produce a tiny persisted scale', () => {
  for (const [w, h] of [[0, 0], [940, 0], [0, 760]]) assert.equal(fitSlideEditor(w, h), null);
  assert.deepEqual(fitSlideEditor(960, 782), {scale: 924 / 1920, sidePager: false});
  assert.deepEqual(fitSlideEditor(940, 762), {scale: 904 / 1920, sidePager: false});
  assert.equal(fitSlideEditor(3000, 2000)?.scale, 0.9);
});

test('slide pager uses the free side gutter on landscape phones without shrinking the slide', () => {
  assert.deepEqual(fitSlideEditor(598, 253), {scale: 241 / 1080, sidePager: true});
  assert.deepEqual(fitSlideEditor(347, 470), {scale: 311 / 1920, sidePager: false});
});

test('open animation pane leaves space for pager on compact stages', () => {
  for (const [w,h] of [[347,238],[354,229],[680,360]]) {
    const layout = fitSlideEditor(w, h)!;
    const gutter = (h - layout.scale * 1080) / 2;
    assert.ok(gutter + (layout.lift ?? 0) >= 48);
    assert.ok(gutter >= (layout.lift ?? 0));
  }
});

test('rulers fit above and left of the page without covering the pager', () => {
  for (const [w,h] of [[347,238],[354,229],[598,253],[680,360],[960,782],[1360,760]]) {
    const {scale, lift = 0, sidePager} = fitSlideEditor(w,h,true)!;
    const gutter = (h - 1080 * scale) / 2;
    assert.ok(gutter - lift >= 19.5);
    assert.ok((w - 1920 * scale) / 2 >= 19.5);
    if (!sidePager) assert.ok(gutter + lift >= 48);
  }
});

test('overview disconnects the old stage and measures the replacement before paint', () => {
  const hook = read('slide/useSlideCanvasScale.ts').split('export function usePresentationCanvasScale')[0];
  assert.match(editor, /useEditorCanvasScale\(stageHostRef, !overviewMode, aids\.rulers\)/);
  assert.match(hook, /useLayoutEffect\([\s\S]*?if \(!mounted \|\| !el\) return/);
  assert.match(hook, /stageHostRef\.current !== el/);
  assert.match(hook, /updateScale\(\);[\s\S]*?\.observe\(el\)[\s\S]*?\.disconnect\(\)[\s\S]*?\[stageHostRef, mounted, rulers\]/);
});

test('overview opens a page through the same selection and preview reset as thumbnails', () => {
  assert.match(editor, /const setFrameIdx = useCallback\([^}]*setFrameIdxState\(idx\)[^}]*setPreviewStep\(null\)/);
  assert.match(editor, /const selectFrame = [^}]*setFrameIdx\(idx\)[^}]*setSelectedBlockId\(null\)/);
  assert.match(editor, /onOpenFrame=[^}]*selectFrame\(idx\);[\s\S]*?setOverviewMode\(false\)/);
  assert.match(editor, /onSelectFrame=\{selectFrame\}/);
  assert.match(editor, /onQuickSwitchFrame=\{selectFrame\}/);
  assert.match(read('slide/SlideOverview.tsx'), /<button[^>]*aria-current=\{idx === safeFrameIdx \? 'page' : undefined\}\s+onClick=\{\(\) => onOpenFrame\(idx\)\}/);
});
