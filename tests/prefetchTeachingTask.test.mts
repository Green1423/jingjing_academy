import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('mathboard prefetch admits delegated teaching-task classrooms but not Step follow-up forks', () => {
  const prefetch = fs.readFileSync(new URL('../src-tauri/crates/kernel-runtime/src/prefetch.rs', import.meta.url), 'utf8');
  const guardStart = prefetch.indexOf('fn view_is_followup_branch');
  const guardEnd = prefetch.indexOf('#[cfg(test)]', guardStart);
  const guard = prefetch.slice(guardStart, guardEnd);
  assert.match(guard, /has_parent && state\.get\("branchKind"\)\.and_then\(\|kind\| kind\.as_str\(\)\) != Some\("teaching-task"\)/);
  assert.match(prefetch, /only_step_followup_branches_are_excluded_from_backend_prefetch/);
  assert.match(prefetch, /assert!\(!view_is_followup_branch\(Some\(&json!\(\{ "branchKind": "teaching-task"/);
  assert.match(prefetch, /assert!\(view_is_followup_branch\(Some\(&json!\(\{ "branchKind": "step-followup", "branchParentSessionId": "teaching-1" \}\)\)\)\)/);
  // Speculation still carries branch metadata into tool guards; relaxing the
  // eligibility gate must not erase the teaching-task nonfinal/finality rules.
  assert.match(prefetch, /origin_is_branch: shadow_origin_is_branch,\s+is_teaching_branch: shadow_is_teaching_branch,/);
  // A legitimate multi-round mathboard build must not be cut off before its
  // commit_step call: use the same progress/loop breaker as the real turn.
  assert.match(prefetch, /use crate::turn::ToolLoopBreaker;/);
  assert.match(prefetch, /let mut prefetch_loop_breaker = ToolLoopBreaker::default\(\);\s+loop \{/);
  assert.doesNotMatch(prefetch, /for _round in 0\.\.8/);
  assert.match(prefetch, /\.observe\(round_signature, round_all_errors, round_made_progress, true\)/);
  assert.match(prefetch, /round_had_effect = true/);
  assert.match(prefetch, /shadow_doc\.read\(\)\.await\.revision != round_start_revision/);
  assert.doesNotMatch(prefetch, /DBG |prefetch-debug/);
  const controller = fs.readFileSync(new URL('../src/components/StepAutoController.tsx', import.meta.url), 'utf8');
  assert.match(controller, /activeSessionIsBranch: isStepBranchSession\(activeSession\)/);
  assert.match(controller, /isGraphStepStage\(activeStage\)/);
  assert.equal((controller.match(/api\.prefetchNextStep\(\s*prompt, docId, sessionId, snapDoc\.revision, snapDoc\.steps\.length \+ 1,/g) ?? []).length, 1);
});
