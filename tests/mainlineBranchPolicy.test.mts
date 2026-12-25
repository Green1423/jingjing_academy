import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  mainlineFilePayloadChanged,
  mainlineHasBranches,
  mainlineHasThreeTierBranches,
  PROTECTED_MAINLINE_FILE_FIELDS,
} from '../src/utils/mainlineBranchPolicy.ts';

const session = (id: string, viewState: Record<string, unknown> = {}) => ({ id, viewState });
const main = session('main');
const lesson = session('lesson', { branchKind: 'teaching-task', branchParentSessionId: 'main' });
const followup = session('followup', { branchKind: 'step-followup', branchParentSessionId: 'lesson' });

test('late open-stage effects check the originating mainline before switching or recording a stage', () => {
  const root = new URL('../', import.meta.url);
  const turn = fs.readFileSync(new URL('src-tauri/crates/kernel-runtime/src/turn.rs', root), 'utf8');
  assert.match(turn, /tc_name == "skill" \|\| mainline_file_or_step_tool\(&tc_name\)[\s\S]*?live\.id == origin_doc_id[\s\S]*?mainline_has_branches\(&live, origin_session_id\.as_deref\(\)\)/);
  const send = fs.readFileSync(new URL('src/store/actions/sendPromptAction.ts', root), 'utf8');
  const effect = send.slice(send.indexOf("case 'ui-effect'"), send.indexOf("eff.kind === 'handover-control'"));
  assert.match(effect, /isMainlineWithBranches\(get\(\).doc, originSessionId\)[\s\S]*?break;[\s\S]*?eff.kind === 'open-stage'[\s\S]*?launchStageForSession/);
});

test('three-tier mainline read-only lock requires mainline → teaching task → Step followup', () => {
  const direct = session('direct', { branchKind: 'step-followup', branchParentSessionId: 'main' });
  const legacy = session('legacy', { branchParentSessionId: 'lesson' });
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main] }, 'main'), false);
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson] }, 'main'), false, 'two tiers stay editable');
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, direct] }, 'main'), false, 'mainline→Step is only two tiers');
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson, direct] }, 'main'), false, 'siblings do not form three tiers');
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson, legacy] }, 'main'), true);
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson, followup] }, 'main'), true);
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson, followup] }, 'lesson'), false, 'teaching branch remains editable');
  assert.equal(mainlineHasThreeTierBranches({ sessions: [main, lesson, followup] }, 'followup'), false, 'Step branch remains editable');
});

test('only a root with a direct branch has the mainline teaching restriction', () => {
  assert.equal(mainlineHasBranches({ sessions: [main] }, 'main'), false);
  assert.equal(mainlineHasBranches({ sessions: [main, lesson] }, 'main'), true);
  assert.equal(mainlineHasBranches({ sessions: [main, session('direct', { branchParentSessionId: 'main' })] }, 'main'), true);
  assert.equal(mainlineHasBranches({ sessions: [lesson, followup] }, 'lesson'), false);
  assert.equal(mainlineHasBranches({ sessions: [main, followup] }, 'main'), false);
  assert.equal(mainlineHasBranches({ sessions: [main, lesson, followup] }, 'main'), true);
  assert.equal(mainlineHasBranches({ sessions: [main, lesson, followup] }, 'other'), false);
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
  for (const name of ['open_teaching_stage', 'study_file_create', 'study_file_select', 'markdown_note_upsert', 'canvas_upsert_card', 'mathboard_upsert', 'mindmap_upsert_node', 'slide_upsert_block', 'flashcard_upsert_card', 'commit_step']) {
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
  assert.match(notes, /if \(mainlineLocked\)[\s\S]{0,280}confirmAction/);
  assert.match(notes, /disabled=\{mainlineLocked\}/);
  assert.ok((steps.match(/mainlineHasThreeTierBranches\(/g) ?? []).length >= 5, 'move/delete also reject before optimistic UI updates');
  const math = fs.readFileSync(new URL('src/store/actions/mathboardActions.ts', root), 'utf8');
  assert.match(math, /updateMathBoardViewport[\s\S]{0,350}mainlineHasThreeTierBranches/);
  assert.ok((math.match(/mainlineHasThreeTierBranches\(/g) ?? []).length >= 3);
  const controller = fs.readFileSync(new URL('src/components/StepAutoController.tsx', root), 'utf8');
  assert.match(controller, /live\.pendingApproval \|\|[\s\S]{0,100}mainlineHasBranches\(live\.doc, activeSessionId\)/);
  const turn = fs.readFileSync(new URL('src-tauri/crates/kernel-runtime/src/turn.rs', root), 'utf8');
  assert.match(turn, /let mut mainline_locked = !origin_is_branch[\s\S]{0,200}mainline_three_tier_file_lock/);
  assert.match(turn, /if mainline_locked \{\s*mode_tools\.retain/);
  assert.match(turn, /!mainline_teaching_blocked[\s\S]*?last_injected_mode_skill/);
  const prefetch = fs.readFileSync(new URL('src-tauri/crates/kernel-runtime/src/prefetch.rs', root), 'utf8');
  assert.doesNotMatch(prefetch, /branchKind"\).*== Some\("teaching-task"\)[\s\S]{0,80}return false;\s*\}\s*state\.get\("branchParentSessionId/);
  assert.match(prefetch, /origin_is_branch: shadow_origin_is_branch/);
  assert.match(prefetch, /is_teaching_branch: shadow_is_teaching_branch/);
  const pin = fs.readFileSync(new URL('src-tauri/crates/kernel-runtime/src/pin.rs', root), 'utf8');
  assert.ok((pin.match(/mainline_three_tier_file_lock\(/g) ?? []).length >= 4, 'pin guards before model and before both writes');
});
