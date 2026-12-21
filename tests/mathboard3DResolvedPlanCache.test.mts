import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('3D orbit frames reuse resolved visibility and extent without caching projected primitives', () => {
  const render = fs.readFileSync(new URL('../src/utils/mathboard3d/render.ts', import.meta.url), 'utf8');
  assert.match(render, /const resolvedPlanCache = new WeakMap<MathBoard3DResolvedScene,/);
  assert.match(render, /let plan = options\.resolved \? resolvedPlanCache\.get\(options\.resolved\) : undefined;/);
  assert.match(render, /plan = \{ visible, issues: resolved\.issues, extent \};\s+if \(options\.resolved\) resolvedPlanCache\.set\(options\.resolved, plan\);/);
  assert.match(render, /const \{ visible, issues, extent \} = plan;\s+const projector = createProjector\(scene\.view, width, height, extent\);/);
  // Only frame-invariant inputs are cached. Standalone/export calls without a
  // memoized resolved object must still resolve from the supplied scene.
  assert.match(render, /const resolved = options\.resolved \?\? resolveScene\(scene, draft\);/);
  assert.doesNotMatch(render, /WeakMap<[^>]*primitive/i);
});
