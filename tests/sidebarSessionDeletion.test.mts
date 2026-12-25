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
const { ensureStageFileRegistry } = await import('../src/utils/stageFiles.ts');
const { collectSessionArtifacts } = await import('../src/utils/sessionArtifacts.ts');
const { createSidebarLibrarySelector } = await import('../src/utils/sidebarLibrary.ts');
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

test('a stale file id or a mismatched archive kind never deletes the current stage', () => {
  const store = fixture('other');
  const {doc,deleteSessionFile} = store.getState();
  const current = {...doc, stageFileActiveIds:{canvas:'live'}, cards:[{id:'keep',markdown:'不能误删'}],
    stageFiles:[{id:'archived',kind:'slide',fileName:'讲稿.slides'}]};
  store.setState({doc:current});
  for (const fileId of ['gone','archived','','  ']) {
    assert.equal(deleteSessionFile({kind:'canvas',fileId}),false);
    assert.equal(store.getState().doc,current);
    assert.equal(store.getState().docUndoStack.length,1);
  }
});

test('removing another stage preserves the visible lesson, its pins and playback', () => {
  const store=fixture('other');
  const {doc,deleteSessionFile}=store.getState();
  const steps=[{stepIndex:1,summary:'保留',cards:[{id:'snapshot'}]}];
  const pins=[{id:'visible-pin'}];
  const sessions=doc.sessions.map(s=>s.id==='other'?{...s,activeStage:'mindmap',messages:[]}:s);
  store.setState({stepMode:true,activeStepIndex:1,doc:{...doc,sessions,steps,pinTags:pins,
    cards:[{id:'delete'}],stageFileActiveIds:{mindmap:'live',canvas:'old'},
    stepHistories:{live:steps,old:[{stepIndex:1}]}}});
  assert.equal(deleteSessionFile({kind:'canvas',fileId:'old'}),true);
  const next=store.getState();
  assert.equal(next.doc.sessions.at(-1).activeStage,'mindmap');
  assert.equal(next.doc.steps,steps);
  assert.equal(next.doc.pinTags,pins);
  assert.deepEqual(next.doc.stepHistories,{live:steps});
  assert.deepEqual(next.doc.cards,[]);
  assert.equal(next.stepMode,true);
});

test('3D and complex-only boards retain file identity when another stage is active', () => {
  for (const dimension of ['scene3d','complexPlane']) {
    const stageData={...createEmptySessionStageData('lesson','数学'),stageFileActiveIds:{math:'keep'},
      mathBoard:{objects:[],[dimension]:{objects:[{id:'A'}]}}};
    const session=ensureStageFileRegistry({id:'lesson',title:'数学',activeStage:'canvas',messages:[],stageData} as any);
    assert.equal(collectSessionArtifacts(session).find(f=>f.kind==='math')?.fileId,'keep');
  }
});

test('removing the inactive primary file promotes a sibling without leaving the active lesson', () => {
  const store=fixture('other');
  const {doc,deleteSessionFile}=store.getState();
  const steps=[{stepIndex:1,summary:'当前课'}];
  const sibling={id:'second',kind:'canvas',fileName:'习题.canvas',cards:[{id:'new'}],
    pinTags:[{id:'visible',answer:'旧答复'},{id:'saved'}],steps:[{stepIndex:1,summary:'习题'}]};
  const sessions=doc.sessions.map(s=>s.id==='other'?{...s,activeStage:'mindmap',messages:[]}:s);
  store.setState({stepMode:true,doc:{...doc,sessions,steps,cards:[{id:'old'}],
    stageFiles:[sibling],stageFileActiveIds:{mindmap:'live',canvas:'first'},
    stepHistories:{first:steps,live:steps},pinTags:[{id:'visible'}]}});
  assert.equal(deleteSessionFile({kind:'canvas',fileId:'first'}),true);
  const next=store.getState().doc;
  assert.equal(next.sessions.at(-1).activeStage,'mindmap');
  assert.equal(next.steps,steps);
  assert.deepEqual(next.cards,sibling.cards);
  assert.deepEqual(next.pinTags,[{id:'visible'},{id:'saved'}]);
  assert.deepEqual(next.stageFiles,[]);
  assert.equal(next.stageFileActiveIds.canvas,'second');
  assert.deepEqual(next.stepHistories,{live:steps,second:sibling.steps});
});

test('sidebar ignores streamed messages but notices rename, branch status and visible order', () => {
  const select=createSidebarLibrarySelector();
  const rows = (allSessions:any[])=>select({docId:'book',allSessions,examPapers:[]}).sessions;
  const sessions=Array.from({length:10},(_,id)=>({id:String(id),title:'课'+id}));
  const before=rows(sessions);
  assert.equal(before.length,8);
  assert.equal(rows(sessions.map(s=>({...s,messages:[{text:'新回复'}]}))),before);
  assert.notEqual(rows([{...sessions[0],title:'改名'},...sessions.slice(1)]),before);
  assert.equal(rows([{...sessions[0],viewState:{branchParentSessionId:'p'}},...sessions.slice(1)])[0].id,'1');
  assert.equal(rows(sessions.slice().reverse())[0].id,'9');
});

test('deleting an archived sibling retains the live file, its steps and unrelated history', () => {
  const store = fixture('other');
  const {doc, deleteSessionFile}=store.getState();
  const steps=[{stepIndex:1,summary:'当前'}];
  store.setState({doc:{...doc, steps,stageFileActiveIds:{canvas:'live'},
    stepHistories:{archived:[{stepIndex:1}],live:steps},
    stageFiles:[{id:'archived',kind:'canvas',fileName:'习题.canvas'}]}});
  assert.equal(deleteSessionFile({kind:'canvas',fileId:'archived'}),true);
  const after=store.getState().doc;
  assert.deepEqual(after.stageFiles,[]);
  assert.deepEqual(after.steps,steps);
  assert.deepEqual(after.stepHistories,{live:steps});
  assert.equal(after.stageFileActiveIds.canvas,'live');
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
