import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const rust = (name: string) => fs.readFileSync(new URL(`../src-tauri/crates/kernel-tools/src/${name}`, import.meta.url), 'utf8');

test('turn cancellation is selected alongside approval and learner-question waits', () => {
  for (const [file, pending] of [['approval.rs', 'remove_pending(&request_id)'], ['dispatch_ask_user.rs', 'remove_pending(&request_id)']] as const) {
    const source = rust(file);
    assert.match(source, /_ = super::wait_for_turn_cancel\(ctx\) => \{/);
    assert.ok(source.includes(pending));
  }
  const approval = rust('approval.rs');
  const cancelArm = approval.slice(approval.indexOf('_ = super::wait_for_turn_cancel(ctx) => {'), approval.indexOf('result = tokio::time::timeout(approval_timeout, rx)'));
  assert.match(cancelArm, /remove_pending\(&request_id\)\.await;/);
  assert.match(cancelArm, /record_audit\(command_label, cwd, "approval-cancelled", None\);/);
  assert.match(cancelArm, /return Err\(super::turn_cancelled_error\("APPROVAL_CANCELLED"\)\);/);
  assert.match(approval, /if ctx\.cancel\.as_ref\(\)\.is_some_and\(\|token\| token\.is_cancelled\(\)\) \{\s+return Err\(super::turn_cancelled_error\("APPROVAL_CANCELLED"\)\);/);
  assert.match(rust('dispatch_ask_user.rs'), /remove_pending\(&request_id\)\.await;\s+return Err\(super::turn_cancelled_error\("ASK_USER_CANCELLED"\)\);/);
});

test('run_command races cancellation against timeout and kills/reaps the child before returning', () => {
  const source = rust('dispatch_exec.rs');
  const start = source.indexOf('let wait_result = {');
  const end = source.indexOf('match out_res {', start);
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);
  assert.match(block, /tokio::select! \{\s+_ = super::wait_for_turn_cancel\(ctx\) => None,\s+result = tokio::time::timeout\(std::time::Duration::from_secs\(timeout_secs\), run\) => Some\(result\)/);
  assert.match(block, /None => \{\s+let _ = child\.kill\(\)\.await;\s+let _ = child\.wait\(\)\.await;\s+ctx\.approval_gate\.record_audit\(&command, &cwd, "cancelled", None\);\s+return Err\(super::turn_cancelled_error\("COMMAND_CANCELLED"\)\);/);
});
