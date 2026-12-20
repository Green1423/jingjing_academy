import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  COMMAND_APPROVAL_TIMEOUT_MS,
  commandApprovalExpiresAt,
  isApprovalTimeoutOutcome,
  isCommandApprovalExpired,
  isTerminalApprovalError,
  normalizeCommandApprovalRequest,
} from '../src/utils/approvalExpiry.ts';

test('approval deadlines mirror the backend 120s wall clock and legacy requests get a fallback deadline', () => {
  assert.equal(COMMAND_APPROVAL_TIMEOUT_MS, 120_000);
  const stamped = { requestId: 'apr-1', expiresAtMs: 5_000 };
  assert.deepEqual(normalizeCommandApprovalRequest(stamped, 1_000), stamped);
  assert.equal(commandApprovalExpiresAt(stamped, 1_000), 5_000);
  assert.equal(isCommandApprovalExpired(stamped, 4_999), false);
  assert.equal(isCommandApprovalExpired(stamped, 5_000), true);
  const legacy = normalizeCommandApprovalRequest({ requestId: 'apr-old' }, 1_000);
  assert.equal(legacy?.expiresAtMs, 121_000);
});

test('only timeout/expired outcomes are terminal; transient IPC errors stay retryable', () => {
  assert.equal(isApprovalTimeoutOutcome({ content: 'Error: EXECUTION_FAILED: APPROVAL_TIMEOUT: 等待用户审批超时' }), true);
  assert.equal(isApprovalTimeoutOutcome({ content: '审批请求 `apr-1` 不存在或已过期' }), true);
  assert.equal(isApprovalTimeoutOutcome({ content: 'Error: EXECUTION_FAILED: command exited 1' }), false);
  for (const error of ['审批请求 `apr-1` 不存在或已过期', 'APPROVAL_EXPIRED', 'approval request no longer pending']) {
    assert.equal(isTerminalApprovalError(error), true, error);
  }
  for (const error of ['TypeError: Failed to fetch', 'IPC channel closed', 'network timeout']) {
    assert.equal(isTerminalApprovalError(error), false, error);
  }
});

test('backend stamps deadline and all UI event paths clear terminal approvals automatically', () => {
  const root = new URL('../', import.meta.url);
  const rustApproval = fs.readFileSync(new URL('src-tauri/crates/kernel-tools/src/approval.rs', root), 'utf8');
  assert.match(rustApproval, /COMMAND_APPROVAL_TIMEOUT_SECONDS: u64 = 120/);
  assert.match(rustApproval, /expires_at_ms,/);
  assert.match(rustApproval, /tokio::time::timeout\(approval_timeout, rx\)/);
  const rustModel = fs.readFileSync(new URL('src-tauri/crates/kernel-tools/src/permissions.rs', root), 'utf8');
  assert.match(rustModel, /pub expires_at_ms: i64/);
  const card = fs.readFileSync(new URL('src/components/CommandApprovalCard.tsx', root), 'utf8');
  assert.match(card, /window\.setTimeout\(\(\) => expireCommandApproval\(requestId\), delay\)/);
  assert.match(card, /if \(!pendingApproval \|\| isCommandApprovalExpired\(pendingApproval\)\) return null;/);
  const docs = fs.readFileSync(new URL('src/store/actions/documentActions.ts', root), 'utf8');
  assert.match(docs, /expireCommandApproval: \(requestId\) =>[\s\S]*?pendingApproval: null/);
  assert.match(docs, /if \(isTerminalApprovalError\(e\)\) \{[\s\S]*?expireCommandApproval\(req\.requestId\)/);
  const turn = fs.readFileSync(new URL('src/store/actions/sendPromptAction.ts', root), 'utf8');
  const concierge = fs.readFileSync(new URL('src/store/actions/conciergeActions.ts', root), 'utf8');
  assert.ok((turn.match(/isApprovalTimeoutOutcome\(ev\.outcome\)/g) ?? []).length >= 1);
  assert.ok((concierge.match(/isApprovalTimeoutOutcome\(ev\.outcome\)/g) ?? []).length >= 2);
  assert.ok((turn.match(/normalizeCommandApprovalRequest\(ev\.request/g) ?? []).length >= 1);
  assert.ok((concierge.match(/normalizeCommandApprovalRequest\(ev\.request/g) ?? []).length >= 1);
});
