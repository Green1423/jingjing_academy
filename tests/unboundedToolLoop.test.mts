import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('agent keeps consecutive tool rounds running until a natural exit instead of pausing at 24', () => {
  const turn = fs.readFileSync(
    new URL('../src-tauri/crates/kernel-runtime/src/turn.rs', import.meta.url),
    'utf8',
  );
  assert.equal(turn.includes('MAX_TOOL_ITERATIONS'), false);
  assert.equal(turn.includes('hit_tool_iteration_limit'), false);
  assert.equal(turn.includes('连续执行了 {MAX_TOOL_ITERATIONS} 轮工具调用'), false);
  assert.equal(/\bsub_step\b/.test(turn), false);
  assert.match(turn, /let mut visual_inspect_counts: HashMap<String, u8> = HashMap::new\(\);\s+[\s\S]{0,1200}?loop \{/);
  const start = turn.indexOf('loop {\n            let mut substream_text');
  assert.ok(start > 0, 'unbounded agent loop exists');
  const body = turn.slice(start, turn.indexOf('// A replaced/stopped run must not persist stale stage/messages', start));
  assert.match(body, /if cancel\.is_cancelled\(\) \{\s+break;/);
  assert.match(body, /if tool_calls\.is_empty\(\) \{\s+break;/);
  assert.match(body, /if conclude_now \{\s+break;/);
  assert.match(body, /stream_failed = true;\s+break;/);
  assert.match(turn, /pub\(crate\) struct ToolLoopBreaker/);
  assert.match(body, /tool_loop_breaker\.observe\(/);
  assert.match(body, /TOOL_LOOP_CIRCUIT_OPEN/);
  assert.match(turn, /consecutive_error_rounds >= 6/);
  assert.match(turn, /same_signature_rounds >= 6/);
  assert.match(turn, /no_progress_staged_rounds >= 8/);
});
