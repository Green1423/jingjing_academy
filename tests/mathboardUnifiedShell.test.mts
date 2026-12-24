import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('2D and 3D MathBoards share one unified rail and bottom-sheet shell', () => {
  const sidebar2d = read('src/components/mathboard/MathBoardSidebar.tsx');
  const panels3d = read('src/components/mathboard3d/MathBoard3DPanels.tsx');
  assert.match(sidebar2d, /<MathBoardSidebarRail dimension="2d" \{\.\.\.props\} \/>/);
  assert.match(panels3d, /<MathBoardSidebarRail dimension="3d" \{\.\.\.props\} \/>/);

  const view2d = read('src/components/MathBoardView.tsx');
  const view3d = read('src/components/mathboard3d/MathBoard3DView.tsx');
  assert.match(view2d, /<MathBoardBottomSheet[\s\S]*?dimension="2d"/);
  assert.match(view3d, /<MathBoardBottomSheet[\s\S]*?dimension="3d"/);
  // Desktop-only left sidebar in 3D: never stacks a vertical rail block above the phone canvas.
  assert.match(view3d, /jj-mb3d-sidebar jj-math-sidebar hidden lg:flex/);
  // Single shared header sidebar button opens either 2D or 3D bottom sheet.
  assert.match(view2d, /threeDController\?\.openSheet\?\.\(\) : setSheetOpen\(true\)/);
});

test('3D orbit hint and view controls share one non-overlapping flex overlay row', () => {
  const view3d = read('src/components/mathboard3d/MathBoard3DView.tsx');
  assert.match(
    view3d,
    /absolute left-2 right-2 top-2 z-20 flex items-center justify-between gap-2[\s\S]*?data-testid="mb3d-orbit-hint"[\s\S]*?data-testid="mb3d-view-controls"/,
  );
  assert.match(view3d, /className="pointer-events-auto flex shrink-0 items-center/);
});

test('short Step boards fit the actual remaining height, including the interactive 3D renderer', () => {
  for (const [file, shell] of [
    ['MathBoardView', 'mb-canvas-shell'],
    ['mathboard3d/MathBoard3DView', 'mb3d-canvas-shell'],
  ]) {
    const source = read('src/components/' + file + '.tsx');
    const classes = source.match(new RegExp('className="([^"]+)"\\s+data-testid="' + shell + '"'))?.[1] ?? '';
    assert.match(classes, /\bmin-h-0\b/);
    assert.doesNotMatch(classes, /min-h-\[\d+px\]/);
    assert.match(classes, /touch-none overscroll-none/);
  }
  const canvas = read('src/components/mathboard3d/MathBoard3DCanvas.tsx');
  assert.match(canvas, /interactive \? 'touch-none overscroll-none' : 'min-h-\[160px\]'/);
  const css = read('src/styles/index.css');
  assert.match(css, /\.jj-board-hint, \.jj-board-overlay \{ anchor-name: --jj-board-view;/);
  assert.match(css, /\.jj-stage-footer-shell:has\(\.jj-narration-row\)[^{]*\{[^}]*grid-template-columns:/);
});

test('Android consumes window insets after native padding to avoid double top/bottom safe-area gaps', () => {
  const kt = read('src-tauri/gen/android/app/src/main/java/com/jingjing/academy/MainActivity.kt');
  assert.match(kt, /v\.setPadding\(bars\.left, bars\.top, bars\.right, bars\.bottom\)/);
  assert.match(kt, /WindowInsetsCompat\.CONSUMED/);
});

test('phone webview disables page zoom/overscroll and core layouts remain elastic', () => {
  const kt = read('src-tauri/gen/android/app/src/main/java/com/jingjing/academy/MainActivity.kt');
  assert.match(kt, /webView\.overScrollMode\s*=\s*View\.OVER_SCROLL_NEVER/);
  assert.match(kt, /setSupportZoom\(false\)/);
  assert.match(kt, /builtInZoomControls\s*=\s*false/);
  assert.match(kt, /swDp >= 600[\s\S]*?systemZoom\.coerceIn\(100, 140\)[\s\S]*?systemZoom\.coerceIn\(100, 115\)/);
  assert.match(kt, /textZoom\s*=\s*targetZoom/);

  const css = read('src/styles/index.css');
  assert.match(css, /html,\s*#root\s*\{[\s\S]*?overflow:\s*hidden;[\s\S]*?overscroll-behavior:\s*none;/);

  const mb = read('src/components/MathBoardView.tsx');
  assert.match(mb, /data-testid="mb-zoom-out"[\s\S]*?className="hidden sm:inline-flex/);
  assert.match(mb, /data-testid="mb-zoom-in"[\s\S]*?className="hidden sm:inline-flex/);
  assert.match(mb, /放大视图/);
  assert.match(mb, /缩小视图/);

  const hall = read('src/components/MainlineHall.tsx');
  assert.doesNotMatch(hall, /min-h-\[680px\]/);

  const shell = read('src/components/mathboard/MathBoardWorkspaceShell.tsx');
  assert.match(shell, /createPortal\(sheet,\s*document\.body\)/);

  const mmToolbar = read('src/components/mindmap/MindmapToolbar.tsx');
  assert.match(mmToolbar, /flex flex-wrap items-center justify-between/);
});

test('board tabs rove without committing a dimension change or collapsing on focus', () => {
  const keyboard = read('src/components/mathboard/useBoardTabs.ts');
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) {
    assert.ok(keyboard.includes(key));
  }
  assert.match(keyboard, /tabs\[next\]\.focus\(\)/);
  assert.doesNotMatch(keyboard, /\.click\(|onChange\(|onTab\(/);
  assert.match(keyboard, /tabIndex: \(focused \?\? selected\) === value \? 0 : -1/);
  for (const [file, count] of [['MathBoardModeSwitch', 3], ['MathBoardWorkspaceShell', 3]] as const) {
    const source = read('src/components/mathboard/' + file + '.tsx');
    assert.equal(source.split('{...tabProps(').length - 1, count);
    assert.equal(source.split('aria-controls=').length - 1, count);
  }
});

test('slide thumbnails have native selection buttons with separately focusable actions', () => {
  const strip = read('src/components/slide/SlideFrameStrip.tsx');
  assert.match(strip, /<button[^>]*aria-current=\{active \? 'page' : undefined\}\s+onClick=\{\(\) => onSelectFrame\(idx\)\}/);
  assert.match(strip, /group-focus-within:opacity-100/);
  assert.match(strip, /onContextMenu=\{\(\) => onSelectFrame\(idx\)\}/);
});

test('board title and dimension labels follow the root type scale without locking the action row', () => {
  const board = read('src/components/MathBoardView.tsx');
  assert.match(board, /<h2 className="text-sm md:text-base font-medium truncate"/);
  assert.match(board, /jj-board-actions flex flex-wrap/);
  assert.match(read('src/components/mathboard/MathBoardModeSwitch.tsx'), /min-w-\[48px\].*text-xs font-medium/);
  assert.match(read('src/styles/index.css'), /@container board \(width < 38rem\)/);
});
