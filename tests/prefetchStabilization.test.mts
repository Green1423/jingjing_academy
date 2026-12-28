import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('step-mode prefetch uses a singleton observer, zero timeout, live-attach join, and bounded retry', () => {
  const tauriLib = read('src-tauri/src/lib.rs');
  assert.match(tauriLib, /runtime\.set_prefetch_observer_sync\(Some\(record_tx\)\);/);
  const prefetchCmdStart = tauriLib.indexOf('async fn prefetch_next_step(');
  assert.ok(prefetchCmdStart > 0);
  const prefetchCmd = tauriLib.slice(prefetchCmdStart, prefetchCmdStart + 500);
  assert.match(prefetchCmd, /-> Result<kernel_runtime::PrefetchRegistration, String>/);
  assert.doesNotMatch(prefetchCmd, /set_prefetch_observer|unbounded_channel/);

  const prefetchRsFull = read('src-tauri/crates/kernel-runtime/src/prefetch.rs');
  const prefetchRs = prefetchRsFull.slice(0, prefetchRsFull.indexOf('#[cfg(test)]'));
  assert.doesNotMatch(prefetchRs, /tokio::time::timeout\(/);
  assert.match(prefetchRs, /checkpoint\.build_request\(cfg, shadow_history, &tools, &turn_key\)/);
  const request = read('src-tauri/crates/kernel-runtime/src/reasoning_resume.rs');
  assert.match(request, /context_budget::request_output_tokens\(cfg, self\.continuing\(\)\)/);
  assert.match(read('src-tauri/crates/kernel-runtime/src/context_budget.rs'), /max_tokens_for_effort\(cfg\.reasoning_effort\)/);
  assert.match(request, /reasoning_effort: cfg\.reasoning_effort,/);
  assert.match(prefetchRs, /pub reason: Option<String>,/);
  assert.match(prefetchRs, /status: "reused", record: Some/);

  const controller = read('src/components/StepAutoController.tsx');
  assert.match(controller, /const MAX_PREFETCH_RETRIES = 2;/);
  assert.match(controller, /reason === 'thinking-limit'\s*\? MAX_PREFETCH_RETRIES \+ 1/);
  assert.match(controller, /const PREFETCH_RETRY_DELAYS_MS = \[3000, 8000\];/);
  assert.match(controller, /status === 'skipped:turn-active' \|\| status === 'skipped:empty-history' \|\| status === 'skipped:no-session'/);
  assert.match(controller, /else if \(update\.state === 'failed'\)/);
  assert.match(controller, /return clearPrefetchSlots;\s*\}, \[docId, activeSessionId, viewMode, docRevision, activeStage, stepMode,\s*prefetchEnabled, prefetchConfigKey, prefetchHold, activeStepIndex, docStepsLength\]/);
  assert.match(controller, /后台预取下一步失败/);

  const apiKernel = read('src/api/kernel.ts');
  assert.match(apiKernel, /export async function prefetchNextStep\([\s\S]*?\): Promise<PrefetchRegistration>/);
});
