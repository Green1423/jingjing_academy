import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('compaction prunes older visual-inspect images while retaining newest diagnostics and user uploads', () => {
  const source = fs.readFileSync(new URL('../src-tauri/crates/kernel-runtime/src/compaction.rs', import.meta.url), 'utf8');
  const start = source.indexOf('fn prune_older_visual_inspect_images');
  const end = source.indexOf('impl AcademyRuntime', start);
  assert.ok(start >= 0 && end > start);
  const helper = source.slice(start, end);
  assert.match(helper, /\.rposition\(\|m\| \{/);
  assert.match(helper, /m\.source_kind\.as_deref\(\) == Some\("visual-inspect"\)/);
  assert.match(helper, /for msg in history\[\.\.newest\]\.iter_mut\(\)/);
  assert.match(helper, /matches!\(block, ContentBlock::Image \{ \.\. \}\)/);
  assert.match(helper, /\*block = ContentBlock::Text \{/);
  assert.match(helper, /已压缩移除旧视觉自检渲染图/);
  assert.ok(source.indexOf('prune_older_visual_inspect_images(&mut hist);') > 0);
  assert.ok(source.indexOf('prune_older_visual_inspect_images(&mut hist);') < source.indexOf('// Pass 1: Model-free tool-result pruning'));
  assert.match(source, /assert_eq!\(prune_older_visual_inspect_images\(&mut history\), 2\)/);
});
