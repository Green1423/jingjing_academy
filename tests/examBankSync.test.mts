import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('exam_create_paper bank mutations stay live and survive uncommitted next-Step rollback', () => {
  const turn = fs.readFileSync(new URL('../src-tauri/crates/kernel-runtime/src/turn.rs', import.meta.url), 'utf8');
  assert.match(turn, /let mut origin_turn_doc = doc_snapshot\.clone\(\);/);
  assert.match(turn, /"exam_create_paper" \| "exam_grade_submission"[\s\S]*?StudyUiEffect::CanvasMutated/);
  assert.match(turn, /if standalone_exam_bank_effect \{\s+standalone_exam_bank_mutated = true;/);
  assert.match(turn, /&& !standalone_exam_bank_effect\s*\{/);
  assert.match(turn, /if standalone_exam_bank_mutated \{[\s\S]*?origin_turn_doc\.exam_papers = turn_doc\.read\(\)\.await\.exam_papers\.clone\(\);/);
});

test('both frontend event streams merge incoming examPapers into the shared bank document', () => {
  for (const file of ['sendPromptAction.ts', 'conciergeActions.ts']) {
    const source = fs.readFileSync(new URL(`../src/store/actions/${file}`, import.meta.url), 'utf8');
    assert.match(source, /examPapers: (?:eff\.document|incoming)\.examPapers \?\? s\.doc\.examPapers \?\? \[\]/);
  }
});
