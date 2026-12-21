import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  confirmAction,
  getPendingConfirmAction,
  resolveConfirmAction,
  subscribeConfirmAction,
} from '../src/utils/confirmAction.ts';

test('confirmAction resolves accept/cancel, rejects stale ids, and supersedes older requests', async () => {
  let notifications = 0;
  const unsubscribe = subscribeConfirmAction(() => notifications++);
  try {
    const accepted = confirmAction({ title: '删除笔记？', description: '不可撤销', confirmLabel: '删除笔记' });
    assert.deepEqual(getPendingConfirmAction()?.options, {
      title: '删除笔记？', description: '不可撤销', confirmLabel: '删除笔记', cancelLabel: '取消',
    });
    const firstId = getPendingConfirmAction()!.id;
    resolveConfirmAction(firstId - 1, true);
    assert.ok(getPendingConfirmAction(), 'stale ids cannot dismiss the active request');
    resolveConfirmAction(firstId, true);
    assert.equal(await accepted, true);
    assert.equal(getPendingConfirmAction(), null);

    const cancelled = confirmAction({ title: '删除 Step？', description: '仅删除快照' });
    resolveConfirmAction(getPendingConfirmAction()!.id, false);
    assert.equal(await cancelled, false);

    const older = confirmAction({ title: '旧请求', description: '应被取消' });
    const newer = confirmAction({ title: '新请求', description: '保留' });
    assert.equal(await older, false);
    const id = getPendingConfirmAction()!.id;
    assert.equal(getPendingConfirmAction()!.options.title, '新请求');
    resolveConfirmAction(id, true);
    assert.equal(await newer, true);
    assert.ok(notifications >= 6);
  } finally {
    const current = getPendingConfirmAction();
    if (current) resolveConfirmAction(current.id, false);
    unsubscribe();
  }
});

test('NoteEditor and Step context menu use the app-level confirm host instead of window.confirm', () => {
  const note = fs.readFileSync(new URL('../src/components/NoteEditorView.tsx', import.meta.url), 'utf8');
  const menu = fs.readFileSync(new URL('../src/components/contextmenu/items/AdditionalMenuItems.tsx', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(note, /window\.confirm\s*\(/);
  assert.doesNotMatch(menu, /window\.confirm\s*\(/);
  assert.match(note, /await confirmAction\(\{/);
  assert.match(note, /confirmLabel: '删除笔记'/);
  assert.match(menu, /void confirmAction\(\{/);
  assert.match(menu, /confirmLabel: '删除这个 Step'/);
  assert.match(app, /<ConfirmActionHost \/>/);
});
