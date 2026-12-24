import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createStore } from 'zustand/vanilla';
import { resolveContextTarget } from '../src/components/contextmenu/resolveContextTarget.ts';
import { getPendingConfirmAction, resolveConfirmAction } from '../src/utils/confirmAction.ts';

const source = new URL('../src/', import.meta.url);
const hooks = registerHooks({
  resolve(id, context, next) {
    if (id.startsWith('@/')) return next(new URL(id.slice(2) + '.ts', source).href, context);
    if (id.startsWith('.') && !id.endsWith('.ts') && context.parentURL?.startsWith(source.href)) {
      return next(id + '.ts', context);
    }
    return next(id, context);
  },
});
const { createSessionActions } = await import('../src/store/actions/sessionActions.ts');
const { createDocumentActions } = await import('../src/store/actions/documentActions.ts');
const { createEmptySessionStageData, emptyNotebookDocument } = await import('../src/store/documentHelpers.ts');
const { flushDocumentSaves } = await import('../src/api/kernel.ts');
hooks.deregister();

function fixture(activeSessionId: string | null) {
  const sessions = [
    { id: 'main', title: '主线' },
    { id: 'lesson', viewState: { branchParentSessionId: 'main', branchKind: 'teaching-task' } },
    { id: 'ask', viewState: { branchParentSessionId: 'lesson', branchKind: 'step-followup' } },
    { id: 'other', title: '其他笔记' },
  ];
  const doc = {
    ...emptyNotebookDocument(), ...createEmptySessionStageData('main', '主线'),
    id: 'book', sessions, revision: 10, activeSessionId: activeSessionId ?? 'main',
    notes: [{ id: 'note', fileName: '内容.md', markdown: '正文' }], activeNoteId: 'note',
    examPapers: [{ sourceSessionId: 'ask' }, { sourceSessionId: 'other' }],
    schedules: [{ sourceSessionId: 'lesson' }, { id: 'shared' }],
  };
  return createStore<any>((set, get) => ({
    doc, activeSessionId, viewMode: activeSessionId ? 'session' : 'hub',
    docUndoStack: [doc], docRedoStack: [doc], mainlineHallOpen: !!activeSessionId,
    pendingStepPrefetch: { sessionId: 'main', state: 'queued' },
    stopSpeaking() {}, showToast() {},
    ...createDocumentActions({ set, get }),
    ...createSessionActions({ set, get }),
  }));
}

test('a page selection cannot hide the sidebar session menu', () => {
  const { doc } = fixture('main').getState();
  const options = { doc, notebooks: [], viewMode: 'session', activeStage: 'none' };
  const data = { selectedText: '正文', zone: 'sidebar', sessionId: 'other' };
  assert.deepEqual(resolveContextTarget({ ...options, data } as any),
    { kind: 'session', sessionId: 'other', title: '其他笔记' });
  assert.equal(resolveContextTarget({ ...options, data: { ...data, zone: null } } as any).kind, 'selection');
});

test('confirmed removal of the open three-tier session saves before clearing its histories', async (context) => {
  const store = fixture('main');
  const { mutateDocument, deleteSession } = store.getState();
  assert.equal(mutateDocument((doc) => ({ ...doc, notes: [] })), false);
  const calls: string[] = [];
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (cmd, args) => {
    calls.push(cmd === 'clear_session_state' ? args.sessionId : cmd);
  } } } as any;
  context.after(() => { delete globalThis.window; });
  const removing = deleteSession('main');
  assert.equal(store.getState().doc.sessions.length, 4);
  resolveConfirmAction(getPendingConfirmAction()!.id, true);
  await removing;
  await flushDocumentSaves();
  const { doc, activeSessionId, viewMode, docUndoStack, docRedoStack, mainlineHallOpen } = store.getState();
  assert.deepEqual(doc.sessions.map(session => session.id), ['other']);
  assert.deepEqual([doc.id, doc.revision, doc.activeSessionId, activeSessionId, viewMode], ['book', 11, null, null, 'hub']);
  assert.deepEqual([doc.notes, docUndoStack, docRedoStack, mainlineHallOpen], [[], [], [], false]);
  assert.equal(store.getState().pendingStepPrefetch, null);
  assert.deepEqual(doc.examPapers, [{ sourceSessionId: 'other' }]);
  assert.deepEqual(doc.schedules, [{ id: 'shared' }]);
  assert.deepEqual(calls, ['save_document', 'main', 'lesson', 'ask']);
});

test('a failed document save does not erase the private history', async (context) => {
  const store = fixture('main');
  const calls: string[] = [];
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (cmd) => {
    calls.push(cmd);
    throw new Error('write failed');
  } } } as any;
  context.after(() => { delete globalThis.window; });
  context.mock.method(console, 'error', () => {});
  const removing = store.getState().deleteSession('other');
  await flushDocumentSaves();
  await removing;
  assert.ok(calls.length > 0 && calls.every(cmd => cmd === 'save_document'));
});

test('cancelling or changing the confirmed subtree keeps the session intact', async () => {
  const store = fixture('main');
  const { deleteSession, doc } = store.getState();
  const cancelled = deleteSession('main');
  resolveConfirmAction(getPendingConfirmAction()!.id, false);
  await cancelled;
  assert.equal(store.getState().doc, doc);
  const changed = deleteSession('main');
  const updated = { ...doc, sessions: doc.sessions.filter(session => session.id !== 'ask') };
  store.setState({ doc: updated });
  resolveConfirmAction(getPendingConfirmAction()!.id, true);
  await changed;
  assert.equal(store.getState().doc, updated);
});

test('deleting another note keeps the open mainline, while deletion from the hub clears a stored working copy', async () => {
  const store = fixture('main');
  const { doc, deleteSession } = store.getState();
  await deleteSession('other');
  assert.equal(store.getState().doc.notes, doc.notes);
  assert.equal(store.getState().activeSessionId, 'main');
  assert.equal(store.getState().pendingStepPrefetch.sessionId, 'main');
  assert.equal(store.getState().doc.sessions.length, 3);
  const hub = fixture(null);
  const removing = hub.getState().deleteSession('main');
  resolveConfirmAction(getPendingConfirmAction()!.id, true);
  await removing;
  assert.equal(hub.getState().doc.activeSessionId, null);
  assert.deepEqual(hub.getState().doc.notes, []);
});
