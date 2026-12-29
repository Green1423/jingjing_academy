import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (relative: string) => fs.readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8');

test('system prompt, general-chat skill, branch prompt, and tool schemas forbid lecturing in chat dialog', () => {
  const prompt = read('src-tauri/crates/kernel-prompt/src/lib.rs');
  assert.match(prompt, /严禁在聊天对话框正文讲解知识点/);
  assert.match(prompt, /聊天正文仅作简短沟通与引导/);

  const skills = read('src-tauri/crates/kernel-vault/src/skills_seed.rs');
  assert.match(skills, /严禁在聊天对话框正文讲解知识点/);
  assert.match(skills, /严禁在聊天对话框正文讲解知识点（含写完笔记后）/);
  assert.match(skills, /自动解锁该舞台写入\/Step 工具与技能/);

  const turn = read('src-tauri/crates/kernel-runtime/src/turn.rs');
  assert.match(turn, /严禁在聊天对话框正文讲解知识点/);
  assert.match(turn, /严禁在聊天对话框正文复述或展开讲解讲稿/);

  const schemas = read('src-tauri/crates/kernel-tools/src/schemas.rs');
  assert.match(schemas, /严禁在聊天对话框正文直接讲解知识点/);
  assert.match(schemas, /严禁写完笔记后在聊天正文替代讲解舞台直接授课/);
});

test('NoteEditorView tucks DiagramEdits into the formatting toolbar as a compact popover trigger', () => {
  const note = read('src/components/NoteEditorView.tsx');
  assert.match(note, /<DiagramEdits key=\{activeNote\.id\} compact markdown=\{draft\}/);
  // Ensure the standalone extra DiagramEdits row after TableBuilder is gone.
  const afterTable = note.slice(note.indexOf('tableNote === activeNote.id'));
  assert.doesNotMatch(afterTable.slice(0, 400), /<DiagramEdits/);

  const edits = read('src/components/diagram/DiagramEdits.tsx');
  assert.match(edits, /compact\?: boolean;/);
  assert.match(edits, /data-testid="diagram-edits-toggle"/);
  assert.match(edits, /<SafePopoverContent/);
  assert.doesNotMatch(edits, /transition-all|backdrop-blur|animate-pulse/);
});
