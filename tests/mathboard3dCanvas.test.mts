import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('beta.2 canvas math image list counts 3D scene objects instead of dropping 3D-only files', () => {
  const listing = read('src/utils/sessionMathImages.ts');
  assert.match(listing, /import \{ normalizeMathBoard3DScene \} from '@\/utils\/mathboard3d\/scene'/);
  assert.match(listing, /file\.spec\.mode === '3d'/);
  assert.match(listing, /normalizeMathBoard3DScene\(file\.spec\.scene3d \?\? \{\}\)\.objects\.filter\(o => o\.kind !== 'unresolved'\)\.length/);
  assert.match(listing, /dimension: file\.spec\.mode === 'complex' \? 'complex' as const : is3D \? \('3d' as const\) : \('2d' as const\)/);
  assert.match(listing, /\.filter\(\(file\) => file\.objectCount > 0\)/);
  const modal = read('src/components/canvas/InsertMathImageModal.tsx');
  assert.match(modal, /image\.dimension === '3d' \? '3D' : '2D'/);
  const canvas = read('src-tauri/crates/kernel-tools/src/dispatch_canvas.rs');
  assert.match(canvas, /let is_3d = source_map\.get\("mode"\)\.and_then\(Value::as_str\) == Some\("3d"\)/);
  assert.match(canvas, /is_3d && scene_objects == 0/);
  assert.match(canvas, /raw fence JSON|MATHBOARD_FENCE_WRITE_BLOCKED/);
});

test('beta.2 mode tools and background math tools are wired to runtime roles and active math inference', () => {
  const registry = read('src-tauri/crates/kernel-tools/src/lib.rs');
  for (const name of ['mathboard_create_file', 'mathboard_set_dimension', 'mathboard3d_read', 'mathboard3d_upsert', 'mathboard3d_remove']) {
    assert.ok(registry.includes(`"${name}"`), `missing registry name ${name}`);
    assert.ok(registry.includes(`dispatch_mathboard3d::${name.replace(/^(mathboard3d_)(read|upsert|remove)$/, 'mathboard3d_$2')}(args, ctx)`), `missing dispatch for ${name}`);
  }
  const models = read('src-tauri/crates/kernel-vault/src/models.rs');
  const allowed = models.slice(models.indexOf('pub fn allowed_tools'));
  const canvasStep = allowed.slice(allowed.indexOf('Self::CanvasStep =>'), allowed.indexOf('Self::MindmapStep =>'));
  for (const name of ['mathboard_create_file', 'mathboard_read', 'mathboard_upsert', 'mathboard_remove', 'mathboard3d_read', 'mathboard3d_upsert', 'mathboard3d_remove']) {
    assert.ok(canvasStep.includes(`"${name}"`), `CanvasStep missing ${name}`);
  }
  const mathStep = allowed.slice(allowed.indexOf('Self::MathStep =>'), allowed.indexOf('Self::SocraticDrill =>'));
  for (const name of ['mathboard_set_dimension', 'mathboard3d_read', 'mathboard3d_upsert', 'mathboard3d_remove']) {
    assert.ok(mathStep.includes(`"${name}"`), `MathStep missing ${name}`);
  }
  const helpers = read('src/store/documentHelpers.ts');
  for (const name of ['mathboard3d_upsert', 'mathboard3d_remove', 'mathboard_set_dimension']) {
    assert.ok(helpers.includes(`case '${name}':`), `stage inference missing ${name}`);
  }
  const feedback = read('src-tauri/crates/kernel-runtime/src/visual_feedback.rs');
  assert.match(feedback, /"mathboard3d_upsert"/);
  assert.match(feedback, /is_some_and\(\|id\| !id\.trim\(\)\.is_empty\(\)\)/);
});

test('2.2.0-beta.10 version is synchronized across frontend and Tauri metadata', () => {
  assert.equal(JSON.parse(read('package.json')).version, '2.2.0-beta.10');
  assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).version, '2.2.0-beta.10');
  assert.match(read('src-tauri/Cargo.toml'), /version = "2\.2\.0-beta\.10"/);
  assert.match(read('src/constants/version.ts'), /2\.2\.0-beta\.10/);
  assert.match(read('src-tauri/tauri.conf.json'), /"versionCode": 2201000/);
});
