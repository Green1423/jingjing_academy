import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createStore } from 'zustand/vanilla';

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
const { createNotebookActions } = await import('../src/store/actions/notebookActions.ts');
const { createNotebookTransferActions } = await import('../src/store/actions/notebookTransferActions.ts');
const { createDocumentActions } = await import('../src/store/actions/documentActions.ts');
const { emptyNotebookDocument } = await import('../src/store/documentHelpers.ts');
const { flushDocumentSaves, saveStudyMaterialAnnotations, loadStudyMaterialView } = await import('../src/api/kernel.ts');
hooks.deregister();

function book(id: string) {
  return { ...emptyNotebookDocument(), id, revision: 5, title: id,
    sources: [{id:'src1', filePath:'sources/one.pdf', title:'课本'}, {id:'src2', title:'目录'}] };
}
function fixture(t, invoke) {
  const doc = book('A');
  const messages: string[] = [];
  globalThis.window = { __TAURI_INTERNALS__: { invoke } } as any;
  t.after(async () => { await flushDocumentSaves(); delete globalThis.window; });
  const store = createStore<any>((set, get) => ({
    doc, docUndoStack:[{...doc, title:'before'}], docRedoStack:[{...doc, title:'after'}],
    activeSessionId:null, viewMode:'hub', showToast:message=>messages.push(message), stopSpeaking(){},
    ...createDocumentActions({set,get}), ...createNotebookActions({set,get}), ...createNotebookTransferActions({set,get}),
  }));
  return {store,messages};
}
const tick = () => new Promise<void>(done=>setImmediate(done));

test('two sources pasted in one millisecond can be removed and undone independently', async t => {
  t.mock.method(Date,'now',()=>1000);
  const {store}=fixture(t,async()=>{});
  const {addNotebookSource,deleteNotebookSource}=store.getState();
  addNotebookSource('甲','note','第一段');
  addNotebookSource('乙','note','第二段');
  const [b,a]=store.getState().doc.sources;
  assert.notEqual(b.id,a.id);
  await deleteNotebookSource(b.id);
  assert.equal(store.getState().doc.sources[0].id,a.id);
  store.getState().undoDocument();
  assert.deepEqual(store.getState().doc.sources.slice(0,2),[b,a]);
});

test('flushing a simultaneous edit cannot put a deleted file back on disk', async t => {
  const gate=Promise.withResolvers<void>();
  const writes:any[]=[];
  const {store}=fixture(t,async(cmd,args)=>{
    if(cmd==='delete_study_material') await gate.promise;
    if(cmd==='save_document') writes.push(args.document);
  });
  const removing=store.getState().deleteNotebookSource('src1');
  await tick();
  store.getState().mutateDocument(d=>({...d,title:'并发编辑'}));
  const saving=flushDocumentSaves();
  await tick();
  gate.resolve();
  await Promise.all([removing,saving]);
  await flushDocumentSaves();
  assert.ok(writes.length>0);
  for (const doc of writes) {
    assert.equal(doc.title,'并发编辑');
    assert.deepEqual(doc.sources.map(s=>s.id),['src2']);
  }
  assert.equal(writes.at(-1).revision,7);
});

test('late removal does not touch another notebook with the same imported material id', async t => {
  const gate = Promise.withResolvers<void>();
  const {store,messages} = fixture(t, async cmd=>{ if(cmd==='delete_study_material') await gate.promise; });
  const task = store.getState().deleteNotebookSource('src1');
  await tick();
  const next = book('B');
  store.setState({ doc:next });
  gate.resolve();
  await task;
  assert.equal(store.getState().doc, next);
  assert.deepEqual(messages, []);
});

test('an active export started during removal takes the post-commit snapshot',async t=>{
  const gate=Promise.withResolvers<void>();
  const saved:any[]=[];
  const {store}=fixture(t,async(cmd,args)=>{
    if(cmd==='delete_study_material') await gate.promise;
    if(cmd==='save_document') saved.push(args.document);
    if(cmd==='plugin:dialog|save') return null;
  });
  const removal=store.getState().deleteNotebookSource('src1');
  await tick();
  const exporting=store.getState().exportNotebook();
  await tick();
  gate.resolve();
  await Promise.all([removal,exporting]);
  assert.equal(saved.length,1);
  assert.deepEqual(saved[0].sources.map(s=>s.id),['src2']);
  assert.equal(saved[0].revision,6);
});

test('failed Hub saves keep the current notebook until the next selection succeeds',async t=>{
  t.mock.method(console,'error',()=>{});
  const calls:string[]=[];
  let fail=true;
  const {store,messages}=fixture(t,async(cmd,args)=>{
    calls.push(cmd);
    if(cmd==='save_document' && fail) throw Error('write failed');
    if(cmd==='load_notebook') return book(args.notebookId);
  });
  const {mutateDocument,selectNotebook}=store.getState();
  mutateDocument(d=>({...d,title:'尚未落盘'}));
  await selectNotebook('B');
  assert.equal(store.getState().doc.id,'A');
  assert.equal(store.getState().doc.title,'尚未落盘');
  assert.ok(!calls.includes('load_notebook'));
  assert.match(messages.at(-1),/保存失败/);
  fail=false;
  await selectNotebook('B');
  assert.deepEqual(calls.slice(-2),['save_document','load_notebook']);
  assert.equal(store.getState().doc.id,'B');
});

test('double removal commits once and cannot be undone into a missing file', async t => {
  const calls:string[] = [];
  const {store,messages} = fixture(t, async cmd=>{ calls.push(cmd); });
  const remove = store.getState().deleteNotebookSource;
  await Promise.all([remove('src1'),remove('src1')]);
  await flushDocumentSaves();
  assert.deepEqual(calls,['delete_study_material']);
  assert.equal(messages.length,1);
  const {doc, docUndoStack, docRedoStack} = store.getState();
  assert.equal(doc.revision,6);
  assert.deepEqual(docUndoStack.map(d=>d.title),['before']);
  assert.deepEqual(docRedoStack.map(d=>d.title),['after']);
  for(const row of [doc,...docUndoStack,...docRedoStack]) assert.deepEqual(row.sources.map(s=>s.id),['src2']);
});

test('legacy duplicate source ids cannot remove both rows or delete the wrong file',async t=>{
  const calls:string[]=[];
  const {store,messages}=fixture(t,async cmd=>{calls.push(cmd);});
  const {doc,deleteNotebookSource}=store.getState();
  for (const duplicate of [doc.sources[0],{...doc.sources[0],filePath:'sources/two.pdf'}]) {
    const rows=[...doc.sources,duplicate];
    store.setState({doc:{...doc,sources:rows}});
    await deleteNotebookSource('src1');
    assert.equal(store.getState().doc.sources,rows);
  }
  assert.deepEqual(calls,[]);
  assert.match(messages[0],/重复/);
});

test('failed removal leaves history unchanged, reports only the failure and can be retried', async t => {
  let fail=true;
  const {store,messages} = fixture(t, async ()=>{if(fail) throw Error('占用');});
  const {doc,deleteNotebookSource} = store.getState();
  await deleteNotebookSource('src1');
  assert.equal(store.getState().doc,doc);
  assert.equal(messages.length,1);
  assert.match(messages[0],/占用/);
  fail=false;
  await deleteNotebookSource('src1');
  assert.equal(store.getState().doc.sources.length,1);
});

test('a late notebook switch cannot win over a newer selection', async t => {
  const gate=Promise.withResolvers<void>();
  const calls:string[]=[];
  const {store}=fixture(t, async (cmd,{notebookId})=>{
    if(cmd==='load_notebook'){
      calls.push(notebookId);
      if(notebookId==='B') await gate.promise;
      return book(notebookId);
    }
  });
  const {selectNotebook}=store.getState();
  const slow=selectNotebook('B');
  await tick();
  const latest=selectNotebook('C');
  await tick();
  gate.resolve();
  await Promise.all([slow,latest]);
  assert.equal(store.getState().doc.id,'C');
  assert.deepEqual(calls,['B','C']);
});

test('reading recently closed annotations waits only for writes to the same notebook and material', async t=>{
  const gate=Promise.withResolvers<void>();
  const calls:string[]=[];
  fixture(t,async(cmd,{notebookId,sourceId})=>{
    calls.push(cmd+':'+notebookId+sourceId);
    if(cmd==='save_study_material_annotations') await gate.promise;
  });
  const save=saveStudyMaterialAnnotations('A','1',{strokes:[],stickyNotes:[]});
  const read=loadStudyMaterialView('A','1');
  await loadStudyMaterialView('B','1');
  await tick();
  gate.resolve();
  await Promise.all([read,save]);
  assert.deepEqual(calls,['save_study_material_annotations:A1','load_study_material_view:B1','load_study_material_view:A1']);
});
