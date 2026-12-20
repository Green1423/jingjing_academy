import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  mainlineFilePayloadChanged,
  mainlineHasThreeTierBranches,
  PROTECTED_MAINLINE_FILE_FIELDS,
} from '../src/utils/mainlineBranchPolicy.ts';

const session = (id: string, viewState: Record<string, unknown> = {}) => ({ id, viewState });
const main = session('main');
const lesson = session('lesson', { branchKind: 'teaching-task', branchParentSessionId: 'main' });
const followup = session('followup', { branchKind: 'step-followup', branchParentSessionId: 'lesson' });

test('three-tier mainline read-only lock requires mainline → teaching task → Step followup', () => {
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main] }, 'main'), false);
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson] }, 'main'), false, 'two tiers stay editable');
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, followup] }, 'main'), false, 'mainline→Step is only two tiers');
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson, followup] }, 'main'), true);
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson, followup] }, 'lesson'), false, 'teaching branch remains editable');
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson, followup] }, 'followup'), false, 'Step branch remains editable');
});

test('only file payload changes trip the mainline guard; delegation metadata changes stay available', () => {
  const base = { sessions: [main, lesson, followup] } as any;
  assert.equal(mainlineFilePayloadChanged(base, { ...base, sessions: [...base.sessions, session('sibling')] }), false);
  for (const field of PROTECTED_MAINLINE_FILE_FIELDS) {
    assert.equal(mainlineFilePayloadChanged(base, { ...base, [field]: ['changed'] } as any), true, field);
  }
});

test('startup, store, editor, auto-advance and Rust dispatch enforce the same mainline fence', () => {
  const root = new URL('../', import.meta.url);
  const tools = fs.readFileSync(new URL('src-tauri/crates/kernel-tools/src/lib.rs', root), 'utf8');
  for (const name of ['open_teaching_stage', 'study_file_create', 'markdown_note_upsert', 'canvas_upsert_card', 'mathboard_upsert', 'mindmap_upsert_node', 'slide_upsert_block', 'flashcard_upsert_card', 'commit_step']) {
    assert.ok(tools.includes(`"${name}"`), `Rust fence lists ${name}`);
  }
  assert.match(tools, /MAINLINE_THREE_TIER_READ_ONLY/);
  assert.match(tools, /branch_kind\(branch\) == "teaching-task"[\s\S]*?branch_kind\(step\) == "step-followup"/);
  const docs = fs.readFileSync(new URL('src/store/actions/documentActions.ts', root), 'utf8');
  assert.match(docs, /mainlineHasThreeTierBranches\(prev, get\(\)\.activeSessionId\)[\s\S]*?mainlineFilePayloadChanged/);
  const steps = fs.readFileSync(new URL('src/store/actions/stepActions.ts', root), 'utf8');
  assert.ok((steps.match(/mainlineHasThreeTierBranches\(/g) ?? []).length >= 3, 'enter + both auto modes guarded');
  const notes = fs.readFileSync(new URL('src/components/NoteEditorView.tsx', root), 'utf8');
  assert.ok((notes.match(/readOnly=\{mainlineLocked\}/g) ?? []).length >= 2, 'note body and name are read-only');
});
