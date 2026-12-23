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
  assert.match(cancelArm, /record_audit\(command_label, cwd, "approval-cancelled", None\)\s*\.await;/);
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
  assert.match(block, /None => \{\s+let _ = child\.kill\(\)\.await;\s+let _ = child\.wait\(\)\.await;\s+ctx\.approval_gate\.record_audit\(&command, &cwd, "cancelled", None\)\s*\.await;\s+return Err\(super::turn_cancelled_error\("COMMAND_CANCELLED"\)\);/);
});

test('visual feedback gates unregister pending requests when the turn is cancelled', () => {
  const gate = fs.readFileSync(new URL('../src-tauri/crates/kernel-tools/src/visual_inspect.rs', import.meta.url), 'utf8');
  assert.match(gate, /pub async fn await_result_until\(/);
  assert.match(gate, /_ = cancel\.cancelled\(\) => None,\s+resolved = tokio::time::timeout\(timeout, rx\) => match resolved \{\s+Ok\(Ok\(result\)\) => return Some\(result\),/);
  assert.match(gate, /self\.pending\.lock\(\)\.await\.remove\(request_id\);\s+result\s+\}/);
  const feedback = fs.readFileSync(new URL('../src-tauri/crates/kernel-runtime/src/visual_feedback.rs', import.meta.url), 'utf8');
  assert.equal((feedback.match(/\.await_result_until\(/g) ?? []).length, 4);
  assert.doesNotMatch(feedback, /\.await_result\(/);
  assert.match(feedback, /if cancel\.is_cancelled\(\) \{\s+return feedback_msgs;\s+\}/);
  assert.match(fs.readFileSync(new URL('../src-tauri/crates/kernel-runtime/src/turn.rs', import.meta.url), 'utf8'), /collect_visual_feedback_messages\([\s\S]{0,220}?&cancel,\s+\)/);
  assert.match(fs.readFileSync(new URL('../src-tauri/crates/kernel-runtime/src/concierge.rs', import.meta.url), 'utf8'), /collect_visual_feedback_messages\([\s\S]{0,220}?&cancel,\s+\)/);
});

test('TTS read-script conversion has a Rust-side 60 second bound around stream and collection', () => {
  const tts = fs.readFileSync(new URL('../src-tauri/crates/kernel-runtime/src/tts_script.rs', import.meta.url), 'utf8');
  assert.match(tts, /const TTS_SCRIPT_CONVERSION_TIMEOUT: std::time::Duration = std::time::Duration::from_secs\(60\);/);
  const start = tts.indexOf('let conversion = async {');
  const end = tts.indexOf('Ok(result) => result', start);
  assert.ok(start >= 0 && end > start);
  const block = tts.slice(start, end);
  assert.match(block, /self\s+\.llm\s+\.stream\(req, cancel\.clone\(\)\)/);
  assert.match(block, /collect_read_script\(stream, source_chars\)\.await\.map_err\(\|reason\|[\s\S]{0,150}cfg\.tts_script_provider, cfg\.tts_script_model[\s\S]{0,30}\)\?/);
  assert.match(tts, /timed = tokio::time::timeout\(TTS_SCRIPT_CONVERSION_TIMEOUT, conversion\) => match timed \{/);
  assert.match(tts, /_ = cancel\.cancelled\(\) => Err\("读稿转换已取消"\.into\(\)\),/);
  assert.match(tts, /\.insert\(request_id\.to_string\(\), cancel\.clone\(\)\);/);
  assert.match(tts, /pub fn cancel_tts_script_conversions\(&self, request_ids: &\[String\]\)[\s\S]*?if let Some\(token\) = pending\.remove\(request_id\) \{\s+token\.cancel\(\);/);
  const api = fs.readFileSync(new URL('../src/api/kernel.ts', import.meta.url), 'utf8');
  assert.match(api, /export async function convertTtsReadScript\(text: string, requestId: string\)/);
  assert.match(api, /invoke<TtsReadScript>\('convert_tts_read_script', \{ text, requestId \}\)/);
  assert.match(api, /export async function cancelTtsReadScript\(requestIds: string\[\]\): Promise<void>/);
  assert.match(api, /invoke\('cancel_tts_read_script', \{ requestIds \}\)/);
  const speech = fs.readFileSync(new URL('../src/store/actions/speechActions.ts', import.meta.url), 'utf8');
  assert.match(speech, /activeReadScriptRequestIds\.add\(requestId\)/);
  assert.match(speech, /api\.convertTtsReadScript\(rawNarration, requestId\)/);
  assert.match(speech, /activeReadScriptRequestIds\.delete\(requestId\)/);
  assert.match(speech, /const pendingReadRequests = Array\.from\(activeReadScriptRequestIds\);\s+activeReadScriptRequestIds\.clear\(\);[\s\S]{0,230}?readScriptInflight\.clear\(\);\s+narrationPrepareSeq \+= 1;\s+activePrepare = null;\s+if \(pendingReadRequests\.length > 0 && api\.isTauriRuntime\(\)\) \{\s+void api\.cancelTtsReadScript\(pendingReadRequests\)/);
});

test('embedded Python waits honor the optional turn token and bound late cancellation', () => {
  const python = fs.readFileSync(new URL('../src-tauri/crates/kernel-tools/src/embedded_python.rs', import.meta.url), 'utf8');
  assert.equal((python.match(/cancel: Option<&CancellationToken>/g) ?? []).length, 2);
  assert.equal((python.match(/if cancel\.is_some_and\(CancellationToken::is_cancelled\)/g) ?? []).length, 2);
  assert.match(python, /_ = token\.cancelled\(\) => \{[\s\S]{0,500}?reset_python_worker\(\);[\s\S]{0,120}?return Err\("Python 执行已取消"\.into\(\)\);/);
  assert.match(python, /_ = token\.cancelled\(\) => None,\s+result = timed => Some\(result\)/);
  assert.match(python, /let Some\(result\) = wait else \{\s+let _ = child\.kill\(\)\.await;\s+let _ = child\.wait\(\)\.await;\s+return Err\("Python 执行已取消"\.into\(\)\);\s+\};/);
  const dispatch = rust('dispatch_exec.rs');
  assert.equal((dispatch.match(/ctx\.cancel\.as_ref\(\)/g) ?? []).length, 3);
  assert.match(dispatch, /run_embedded_python\(\s*code,\s*args,\s*cwd\.clone\(\),\s*timeout_secs,\s*ctx\.cancel\.as_ref\(\),\s*\)/);
});
