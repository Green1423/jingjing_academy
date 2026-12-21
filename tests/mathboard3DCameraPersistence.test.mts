import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (relative: string) => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

test('3D camera-only changes bypass undoable whole-document mutation', () => {
  const view = read('../src/components/mathboard3d/MathBoard3DView.tsx');
  assert.match(view, /const onViewChangeRef = useRef\(onViewChange\);\s+onViewChangeRef\.current = onViewChange;/);
  assert.match(view, /const previous = sceneRef\.current;\s+sceneRef\.current = next;\s+if \(previous !== next && previous\.objects === next\.objects && previous\.view !== next\.view && onViewChangeRef\.current\) \{\s+onViewChangeRef\.current\(next\.view\);\s+return;\s+\}\s+onChangeRef\.current\(next\);/);
  const stage = read('../src/components/mathboard/MathBoardStage.tsx');
  assert.match(stage, /const updateMathBoard3DView = useAcademyStore\(\(s\) => s\.updateMathBoard3DView\);/);
  assert.match(stage, /<MathBoard3DView scene=\{scene\} onChange=\{handleSceneChange\} onViewChange=\{updateMathBoard3DView\} title=\{title\} \/>/);
});

test('3D view persistence keeps object references, skips revision/undo, and mirrors the active Step snapshot', () => {
  const actions = read('../src/store/actions/mathboardActions.ts');
  const start = actions.indexOf('updateMathBoard3DView: (view) => {');
  const end = actions.indexOf('insertMathBoardIntoCurrentSession:', start);
  assert.ok(start >= 0 && end > start);
  const block = actions.slice(start, end);
  assert.match(block, /if \(mainlineHasThreeTierBranches\(state\.doc, state\.activeSessionId\)\) return;/);
  assert.match(block, /scene3d: \{ \.\.\.board\.scene3d, view \},/);
  assert.match(block, /const target = stepContentTarget\(syncedWorking\.steps, \{/);
  assert.match(block, /step\.stepIndex === target \? \{ \.\.\.step, mathBoard: normalized \} : step/);
  assert.match(block, /set\(\{ doc: synced \}\);\s+void api\.saveDocument\(synced\);/);
  assert.doesNotMatch(block, /revision:|mutateDocument|docUndoStack/);
  assert.match(read('../src/store/types.ts'), /updateMathBoard3DView: \(view: import\('@\/types\/mathboard3d'\)\.MathBoard3DView\) => void;/);
});
