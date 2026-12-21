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

test('compaction guard compares the full live history before publishing a stale prune or summary', () => {
  const source = fs.readFileSync(new URL('../src-tauri/crates/kernel-runtime/src/compaction.rs', import.meta.url), 'utf8');
  assert.match(source, /let baseline_history = hist\.clone\(\);/);
  assert.match(source, /fn history_still_matches_baseline\(\s+state: &SessionConversationState,\s+baseline_history: &\[Message\],\s+\) -> Result<\(\), String> \{\s+if state\.history != baseline_history \{/);
  const calls = source.match(/history_still_matches_baseline\(st, &baseline_history\)\?;/g) ?? [];
  assert.equal(calls.length, 2, 'both short prune path and summary commit path must guard');
  assert.match(source, /history_still_matches_baseline\(st, &baseline_history\)\?;\s+let remaining = commit_compaction\(/);
  const types = fs.readFileSync(new URL('../src-tauri/crates/kernel-llm/src/types.rs', import.meta.url), 'utf8');
  assert.match(types, /#\[derive\(Debug, Clone, PartialEq, Eq, Serialize, Deserialize\)\]\s+#\[serde\(tag = "type", rename_all = "kebab-case"\)\]\s+pub enum ContentBlock/);
  assert.match(source, /fn compaction_rejects_stale_snapshot_after_append_or_in_place_delta/);
});
