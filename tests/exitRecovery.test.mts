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
const { createSessionActions } = await import('../src/store/actions/sessionActions.ts');
const { createLabActions } = await import('../src/store/interactiveLab.ts');
const { createNotebookActions } = await import('../src/store/actions/notebookActions.ts');
const { flushTurnProgress } = await import('../src/store/turnRecovery.ts');
const { createSendPromptAction } = await import('../src/store/actions/sendPromptAction.ts');
const { createConciergeActions } = await import('../src/store/actions/conciergeActions.ts');
const { createStepActions } = await import('../src/store/actions/stepActions.ts');
const { createBranchActions } = await import('../src/store/actions/branchActions.ts');
const { createRetryActions } = await import('../src/store/actions/retryActions.ts');
const { emptyNotebookDocument, createEmptySessionStageData } = await import('../src/store/documentHelpers.ts');
const { flushDocumentSaves, isPrefetchRegistering, prefetchNextStep } = await import('../src/api/kernel.ts');
const { watchPrefillChat, mergeNextPrefill, prefillPairPrefix } = await import('../src/store/prefillChat.ts');
const { buildTeachingBranchSession, buildResetTeachingBranch } = await import('../src/utils/teachingBranches.ts');
const { collectSessionArtifacts } = await import('../src/utils/sessionArtifacts.ts');
hooks.deregister();

function fixture(doc = {
  ...emptyNotebookDocument(), ...createEmptySessionStageData('lesson', '测试'),
  id: 'book', activeSessionId: 'lesson', revision: 2,
  sessions: ['lesson', 'other'].map(id => ({ id, title: id, messages: [], activeStage: 'none' })),
}) {
  return createStore<any>((set, get) => ({
    doc, activeSessionId: 'lesson', viewMode: 'session', chatItems: [],
    runningTurns: {}, streamingMsgByTurn: {}, thinkingTurns: {}, focusBubbleByTurn: {},
    config: {}, lessonNextSuggestions: [], handoverQuestions: [], focusBeats: [],
    ...createRetryActions({ set, get }), ...createSessionActions({ set, get }), ...createNotebookActions({ set, get }),
    ...createSendPromptAction({ set, get }), ...createConciergeActions({ set, get }),
    ...createStepActions({ set, get }), ...createBranchActions({ set, get }),
    labSelection:null, labReport:null, ...createLabActions({set,get}),
    stepExitVersion: 0, stopSpeaking() {}, refreshSessionTelemetry() {},
    async updateConfigPartial() {}, showToast() {},
  }));
}

test('classroom navigation changes the meter synchronously and never borrows other session counts',async()=>{
  const store=fixture();
  const cached={turnCount:2,stepCount:5,totalTokens:3456};
  store.setState({telemetryBySession:{'session:book:other':cached},telemetry:{totalTokens:999}});
  await store.getState().openSession('other');
  assert.equal(store.getState().telemetry.totalTokens,3456);
  assert.equal(store.getState().telemetry.sessionId,'other');
  await store.getState().openSession('lesson');
  assert.equal(store.getState().telemetry.totalTokens,0);
  assert.equal(store.getState().telemetry.sessionId,'lesson');
});

function host(context) {
  let disk;
  const calls: any[] = [];
  const handlers = new Map();
  globalThis.window = { __TAURI_INTERNALS__: {
    transformCallback: () => 1,
    invoke: async (cmd, args) => {
      calls.push({ cmd, args });
      if (handlers.has(cmd)) return handlers.get(cmd)(args);
      if (cmd === 'save_document') disk = structuredClone(args.document);
      if (cmd === 'save_turn_progress') {
        const threads = args.concierge ? disk.conciergeSessions : disk.sessions;
        const row = threads.find(thread => thread.id === args.sessionId)?.messages.find(item => item.id === args.assistant.id);
        if (row?.turnRecovery?.attemptId === args.attemptId) {
          const marker = row.turnRecovery;
          Object.assign(row, structuredClone(args.assistant), { turnRecovery: args.stopped ? undefined : marker });
        }
      }
    },
  } } as any;
  context.after(async () => { await flushDocumentSaves(); delete globalThis.window; });
  return { calls, handlers, disk: () => structuredClone(disk) };
}

function stepLesson() {
  const store = fixture();
  const { doc } = store.getState();
  const messages = [{ id: 'class', role: 'assistant', text: '原课堂记录' }];
  const steps = [1, 2].map(stepIndex => ({
    stepIndex, cards: [{id: 'card-' + stepIndex}], edges: [], canvasRev: 2, summary: '讲解',
    focus: { pose: 'explaining', bubble: '第' + stepIndex + '步' },
  }));
  const session = { ...doc.sessions[0], activeStage: 'mindmap', teachingMode: 'mindmap-step', messages,
    viewState: { branchKind: 'teaching-task', branchParentSessionId: 'main', branchParentStepIndex: 1 } };
  store.setState({
    doc: { ...doc, steps, cards: steps[1].cards, sessions: [session, doc.sessions[1], { id: 'main', messages: [] }] },
    chatItems: messages, chatDrawerOpen: true, mobileSessionPane: 'chat', speechConfig: {},
  });
  store.getState().enterStepMode();
  return store;
}

const prefill = { notebookId: 'book', sessionId: 'lesson', turnKey: 'session:book:lesson',
  jobId: 17, baseCanvasRev: 2, nextStepNumber: 3, prompt: '继续下一步。', state: 'queued' };

test('classroom prefill streams across Step exit, saves in place and Next consumes just once', async context => {
  const { handlers, disk, calls } = host(context);
  const store = stepLesson();
  const release = Promise.withResolvers<any>();
  const tool = { kind: 'tool', toolCallId: 'c', toolName: 'commit_step' };
  handlers.set('read_prefetch_chat', args => args.cursor === 0
    ? { cursor: 2, entries: [{ kind: 'reasoning', text: '思路' }, { ...tool, pending: true, arguments: '{"summary":"代入"}', text: '' }], ready: false }
    : release.promise);
  const watching = watchPrefillChat(store, prefill);
  await store.getState().exitStepMode();
  await watchPrefillChat(store, { ...prefill });
  assert.equal(store.getState().prefillChat.user.text, prefill.prompt);
  assert.ok(!store.getState().isRunning);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(store.getState().doc.sessions[0].messages.at(-1).reasoning, '思路');
  release.resolve({ cursor: 5, ready: true, thinkingDurationSec: 2, entries: [
    { ...tool, text: '预取成功', pending: false }, { kind: 'text', text: '第三步讲解' }] });
  await watching;
  await flushDocumentSaves();
  const s = store.getState();
  assert.equal(s.stepMode, false);
  assert.equal(s.doc.revision, 2);
  assert.equal(s.doc.steps.length, 2);
  assert.equal(s.activeStepIndex, 2);
  assert.equal(s.prefillChat, null);
  assert.deepEqual(s.chatItems.map(m => m.text), ['原课堂记录', prefill.prompt, '第三步讲解']);
  assert.deepEqual(s.chatItems[2].timeline.map(t => t.kind), ['reasoning', 'tool', 'text']);
  assert.equal(s.chatItems[2].timeline[1].pending, false);
  assert.equal(s.chatItems[2].timeline[1].arguments, '{"summary":"代入"}');
  assert.equal(s.chatItems[2].thinkingDurationSec, 2);
  assert.deepEqual(disk().sessions[0].messages, s.chatItems);
  assert.deepEqual(disk().sessions[2].messages, []);
  assert.deepEqual(calls.filter(c => c.cmd === 'read_prefetch_chat').map(c => c.args.cursor), [0, 2]);
  s.enterStepMode();
  handlers.set('run_agent_turn', args => {
    const snapshot = { ...s.doc.steps[1], stepIndex: 3, canvasRev: 3,
      focus: { pose: 'explaining', bubble: '第三步讲解，观察每一个排列中逆序数的奇偶性与符号之间的对应关系。' } };
    args.onEvent.onmessage({ type: 'text-delta', delta: '第三步讲解' });
    args.onEvent.onmessage({ type: 'ui-effect', effect: { kind: 'step-committed', snapshot } });
    args.onEvent.onmessage({ type: 'turn-finished', stepCommitted: true, handover: false, lessonCompleted: false });
    return 3;
  });
  await s.sendPrompt(prefill.prompt, true, null, undefined, undefined, true);
  assert.equal(store.getState().doc.steps.length, 3);
  assert.deepEqual(store.getState().chatItems.map(m => m.text), ['原课堂记录', prefill.prompt, '第三步讲解']);
  assert.equal(calls.filter(c => c.cmd === 'run_agent_turn').length, 1);
});

test('Next keeps the prepared answer until the Step really commits, including a failed handoff', async context => {
  const { handlers, disk } = host(context);
  const store = stepLesson();
  handlers.set('read_prefetch_chat', () => ({ ready: true, cursor: 1, entries: [{ kind: 'text', text: '已准备好' }] }));
  await watchPrefillChat(store, prefill);
  await flushDocumentSaves();
  const prepared = store.getState().chatItems;
  let pending;
  handlers.set('run_agent_turn', () => {
    pending = disk().sessions[0].messages;
    throw Error('交接时中断');
  });
  await store.getState().sendPrompt(prefill.prompt, true, null, undefined, undefined, true);
  await flushDocumentSaves();
  assert.deepEqual(pending.slice(0, 3), prepared);
  const view = mergeNextPrefill(pending, pending[4].id, prefillPairPrefix(store.getState()), true);
  assert.deepEqual(view.map(m => m.text), ['原课堂记录', prefill.prompt, '已准备好']);
  assert.equal(view.at(-1).id, pending[4].id);
  assert.equal(mergeNextPrefill(pending, pending[4].id, 'prefill-3-different-', true), pending);
  assert.deepEqual(disk().sessions[0].messages.slice(0, 3), prepared);
  assert.deepEqual(store.getState().chatItems.slice(0, 3), prepared);
  assert.equal(store.getState().doc.steps.length, 2);
});

test('a stalled chat channel keeps the classroom busy until the native job settles', async context => {
  const { handlers, calls } = host(context);
  const store = stepLesson();
  const terminal = Promise.withResolvers<any>();
  let attempts = 0;
  handlers.set('read_prefetch_chat', () => {
    if (++attempts <= 3) throw Error('IPC disconnected');
    return { ready: true, cursor: 2, entries: [{ kind: 'text', text: '已找回' }] };
  });
  handlers.set('wait_prefetch_change', () => terminal.promise);
  const reading = watchPrefillChat(store, prefill);
  await new Promise(resolve => setTimeout(resolve, 600));
  assert.equal(store.getState().prefillChat?.job, prefill);
  assert.equal(await store.getState().resetBranch('lesson'), false);
  terminal.resolve({ ...prefill, state: 'ready' });
  await reading;
  assert.equal(store.getState().chatItems.at(-1).text, '已找回');
  assert.equal(calls.filter(c => c.cmd === 'run_agent_turn').length, 0);
});

test('prefill keeps its classroom owner when the learner leaves the session mid-stream', async context => {
  const { handlers, disk } = host(context);
  const store = stepLesson();
  const { doc } = store.getState();
  const owner = doc.sessions[0];
  const ownerStage = {
    ...createEmptySessionStageData(owner.id, owner.title),
    steps: doc.steps,
    cards: doc.cards,
  };
  store.setState({
    doc: { ...doc, sessions: [{ ...owner, stageData: ownerStage }, ...doc.sessions.slice(1)] },
  });
  const release = Promise.withResolvers<any>();
  handlers.set('read_prefetch_chat', args => args.cursor === 0
    ? { cursor: 2, entries: [{ kind: 'reasoning', text: '后台思路' }], ready: false }
    : release.promise);
  const watching = watchPrefillChat(store, prefill);
  await new Promise(resolve => setTimeout(resolve, 0));
  store.setState({ viewMode: 'hub', activeSessionId: null, chatItems: [{ id: 'other', role: 'assistant', text: '其它会话' }] });
  release.resolve({ cursor: 3, ready: true, entries: [{ kind: 'text', text: '后台回复' }] });
  await watching;
  await flushDocumentSaves();
  const current = store.getState();
  assert.deepEqual(current.chatItems.map(item => item.text), ['其它会话']);
  assert.deepEqual(current.doc.sessions[0].messages.map(item => item.text), ['原课堂记录', prefill.prompt, '后台回复']);
  assert.deepEqual(disk().sessions[0].messages, current.doc.sessions[0].messages);
});

test('opening a new lesson parks the previous prefill before changing its teaching mode', async context => {
  const { disk } = host(context);
  const store = stepLesson();
  let activeAtModeChange;
  store.setState({
    prefillChat: { job: prefill },
    pendingStepPrefetch: prefill,
    updateConfigPartial: async () => { activeAtModeChange = disk()?.activeSessionId; },
  });
  await store.getState().startNewSession('', '新课堂');
  assert.notEqual(store.getState().activeSessionId, 'lesson');
  assert.equal(activeAtModeChange, store.getState().activeSessionId);
  assert.equal(store.getState().pendingStepPrefetch, null);
  assert.equal(store.getState().prefillChat.job, prefill);
  assert.equal(disk().sessions.find(s => s.id === 'lesson').stageData.steps.length, 2);
});

test('leaving during native prefill registration parks the lesson before the acknowledgement', async context => {
  const { handlers, disk } = host(context);
  const store = stepLesson();
  let activeAtModeChange;
  store.setState({ updateConfigPartial: async () => { activeAtModeChange = disk()?.activeSessionId; } });
  const registration = Promise.withResolvers<any>();
  handlers.set('prefetch_next_step', () => registration.promise);
  const request = prefetchNextStep(prefill.prompt, 'book', 'lesson', 2, 3);
  try {
    assert.equal(isPrefetchRegistering('book', 'lesson'), true);
    assert.equal(isPrefetchRegistering('book', 'other'), false);
    await store.getState().exitStepMode();
    await store.getState().openSession('other');
    assert.equal(activeAtModeChange, 'other');
  } finally {
    registration.resolve({ status: 'started', record: prefill });
    await request;
  }
  assert.equal(isPrefetchRegistering('book', 'lesson'), false);
});

test('closing during prefill saves an incomplete transcript without a live tool or retry instruction', async context => {
  const { handlers, disk } = host(context);
  const store = stepLesson();
  const finish = Promise.withResolvers<any>();
  handlers.set('read_prefetch_chat', ({ cursor }) => cursor ? finish.promise : {
    cursor: 4, ready: false, entries: [
      { kind: 'reasoning', text: '推导' }, { kind: 'text', text: '已经生成的部分' },
      { kind: 'tool', toolCallId: 'a', toolName: 'commit_step', pending: true, text: '' },
    ],
  });
  const watching = watchPrefillChat(store, prefill);
  await new Promise(resolve => setTimeout(resolve, 0));
  await flushTurnProgress();
  const saved = disk();
  assert.equal(saved.steps.length, 2);
  assert.deepEqual(saved.sessions[0].messages.map(m => m.text), ['原课堂记录', prefill.prompt, '已经生成的部分']);
  const last = saved.sessions[0].messages.at(-1);
  assert.equal(last.isError, true);
  assert.equal(last.timeline.at(-1).pending, false);
  assert.deepEqual(last.timeline.map(t => t.kind), ['reasoning', 'text', 'tool']);
  assert.equal(last.turnRecovery, undefined);
  store.setState({ doc: { ...saved, id: 'another' }, prefillChat: null });
  finish.resolve(null);
  await watching;
  assert.equal(disk().id, 'book');
});

test('returning to the original classroom during a read keeps one pair and retries only lost IPC', async context => {
  const { handlers, calls, disk } = host(context);
  const store = stepLesson();
  const release = Promise.withResolvers<any>();
  let retry = true;
  handlers.set('read_prefetch_chat', ({ cursor }) => {
    if (!cursor) return { cursor: 1, ready: false, entries: [{ kind: 'text', text: '甲' }] };
    if (retry) { retry = false; throw Error('interrupted IPC'); }
    return release.promise;
  });
  const watching = watchPrefillChat(store, prefill);
  await new Promise(resolve => setTimeout(resolve, 0));
  store.getState().openNotebookHub();
  const opening = store.getState().openSession('lesson');
  release.resolve({ cursor: 2, ready: true, entries: [{ kind: 'text', text: '乙' }] });
  await Promise.all([watching, opening]);
  await flushDocumentSaves();
  assert.deepEqual(store.getState().chatItems.map(m => m.text), ['原课堂记录', prefill.prompt, '甲乙']);
  assert.deepEqual(disk().sessions[0].messages, store.getState().chatItems);
  assert.deepEqual(calls.filter(c => c.cmd === 'read_prefetch_chat').map(c => c.args.cursor), [0, 1, 1]);
  assert.equal(calls.filter(c => c.cmd === 'run_agent_turn').length, 0);
});

test('a discarded prefill keeps progress, never overwrites the next question or a different file', async context => {
  const { handlers, disk } = host(context);
  for (const reason of ['discard', 'free', 'file']) {
    const store = stepLesson();
    const finish = Promise.withResolvers<any>();
    handlers.set('read_prefetch_chat', ({ cursor }) => cursor ? finish.promise : {
      cursor: 1, ready: false, entries: [{ kind: 'text', text: '未完' }],
    });
    const watching = watchPrefillChat(store, prefill);
    await new Promise(resolve => setTimeout(resolve, 0));
    await store.getState().exitStepMode();
    if (reason === 'free') {
      handlers.set('run_agent_turn', args => {
        args.onEvent.onmessage({ type: 'text-delta', delta: '新回复' });
        args.onEvent.onmessage({ type: 'turn-finished', stepCommitted: false });
        return 2;
      });
      await store.getState().sendPrompt('新问题', false, null);
    }
    if (reason === 'file') store.setState({ doc: { ...store.getState().doc, stageFileActiveIds: { mindmap: 'B' } } });
    finish.resolve(reason === 'discard' ? null : { cursor: 2, ready: true, entries: [{ kind: 'text', text: '迟到' }] });
    await watching;
    await flushDocumentSaves();
    const rows = disk().sessions[0].messages;
    assert.deepEqual(rows.map(m => m.text), ['原课堂记录', prefill.prompt, '未完', ...(reason === 'free' ? ['新问题', '新回复'] : [])]);
    assert.equal(rows[2].isError, true);
  }
});

test('late prefill cannot write to a different classroom, revision, Step fork or foreground turn', async context => {
  const { handlers } = host(context);
  for (const reason of ['session', 'revision', 'fork', 'turn', 'superseded', 'discarded']) {
    const store = stepLesson();
    const release = Promise.withResolvers<any>();
    handlers.set('read_prefetch_chat', () => release.promise);
    const watching = watchPrefillChat(store, prefill);
    const { doc } = store.getState();
    if (reason === 'session') store.setState({ activeSessionId: 'other', chatItems: [] });
    if (reason === 'revision') store.setState({ doc: { ...doc, revision: 4 } });
    if (reason === 'fork') doc.sessions[0].viewState.branchKind = 'step-followup';
    if (reason === 'turn') store.setState({ runningTurns: { [prefill.turnKey]: true } });
    if (reason === 'superseded') {
      handlers.set('read_prefetch_chat', () => ({ entries: [{ kind: 'text', text: '新任务' }], cursor: 3, ready: true }));
      await watchPrefillChat(store, { ...prefill, jobId: 18 });
    }
    release.resolve(reason === 'discarded' ? null : { entries: [{ kind: 'text', text: '旧任务' }], cursor: 3, ready: true });
    await watching;
    assert.ok(!store.getState().chatItems.some(m => m.text === '旧任务'), reason);
    assert.equal(store.getState().doc.sessions[0].messages.length, reason === 'superseded' ? 3 : 1, reason);
    assert.equal(store.getState().prefillChat, null);
  }
});

test('reopening a lesson replaces the same prepared pair but preserves other files and intervening chat', async context => {
  const { handlers } = host(context);
  const store = stepLesson();
  handlers.set('read_prefetch_chat', ({ jobId }) => ({
    entries: [{ kind: 'text', text: '回复' + jobId }], ready: true, cursor: 4,
  }));
  const prepare = async (jobId, file) => {
    const doc = { ...store.getState().doc, revision: jobId, stageFileActiveIds: { mindmap: file } };
    store.setState({ doc });
    await watchPrefillChat(store, { ...prefill, jobId, baseCanvasRev: jobId });
  };
  await prepare(17, '图一');
  await prepare(18, '图一');
  assert.deepEqual(store.getState().chatItems.map(row => row.text), ['原课堂记录', prefill.prompt, '回复18']);
  await prepare(19, '图二');
  assert.equal(store.getState().chatItems.length, 5);
  const messages = [...store.getState().chatItems, { role: 'user', id: 'free', text: '问一下' }];
  const doc = store.getState().doc;
  store.setState({ chatItems: messages,
    doc: { ...doc, sessions: [{ ...doc.sessions[0], messages }, ...doc.sessions.slice(1)] } });
  await prepare(20, '图二');
  const rows = store.getState().chatItems;
  assert.equal(rows.length, 8);
  assert.equal(new Set(rows.map(m => m.id)).size, rows.length);
  assert.equal(rows[5].text, '问一下');
});

test('a teaching lesson owns its Step forks and exit immediately restores the full classroom', async context => {
  const { calls } = host(context);
  const store = stepLesson();
  const sent = [];
  store.setState({ sendPrompt: async (text, _next, step) => sent.push([store.getState().activeSessionId, step, text]) });
  await store.getState().sendStepFollowup('追问');
  const fork = store.getState().activeSessionId;
  assert.notEqual(fork, 'lesson');
  assert.deepEqual(sent, [[fork, 2, '追问']]);
  assert.equal(calls.find(c => c.cmd === 'fork_session_state').args.parentSessionId, 'lesson');
  assert.deepEqual(store.getState().chatItems, []);
  assert.equal(store.getState().doc.sessions.at(-1).viewState.branchParentStepIndex, 2);
  const release = Promise.withResolvers<void>();
  store.setState({ updateConfigPartial: () => release.promise });
  const exiting = store.getState().exitStepMode();
  const current = store.getState();
  assert.equal(current.activeSessionId, 'lesson');
  assert.equal(current.stepMode, false);
  assert.equal(current.activeStepIndex, 2);
  assert.equal(current.doc.sessions[0].viewState.stepMode, false);
  assert.equal(current.chatItems[0].id, 'class');
  assert.equal(current.chatDrawerOpen, true);
  assert.equal(current.mobileSessionPane, 'chat');
  await current.switchStepBranch(fork);
  assert.equal(store.getState().activeSessionId, 'lesson');
  assert.equal(await current.createStepBranch(), null);
  store.getState().enterStepMode();
  release.resolve();
  await exiting;
  assert.equal(store.getState().stepMode, true, 'late exit must not close a new lesson');
  await store.getState().switchStepBranch(fork);
  assert.equal(store.getState().activeSessionId, fork);
});

test('exit while copying a private fork drops only that fork, even after re-entering the same Step', async context => {
  const { handlers, calls } = host(context);
  const store = stepLesson();
  const copied = Promise.withResolvers<void>();
  handlers.set('fork_session_state', () => copied.promise);
  const pending = store.getState().sendStepFollowup('不能误发');
  await store.getState().exitStepMode();
  store.getState().enterStepMode();
  copied.resolve();
  await pending;
  assert.equal(store.getState().activeSessionId, 'lesson');
  assert.equal(store.getState().doc.sessions.length, 3);
  assert.ok(!calls.some(c => c.cmd === 'run_agent_turn'));
  const created = calls.find(c => c.cmd === 'fork_session_state').args;
  assert.deepEqual(calls.filter(c => c.cmd === 'clear_session_state').map(c => c.args.sessionId), [created.childSessionId]);
});

test('leaving a fork opened on an earlier Step restores the latest classroom graph', async context => {
  host(context);
  const store = stepLesson();
  store.getState().jumpToStep(1);
  assert.equal(store.getState().doc.cards[0].id, 'card-1');
  await store.getState().createStepBranch();
  assert.equal(store.getState().doc.steps.length, 1);
  await store.getState().exitStepMode();
  assert.equal(store.getState().activeStepIndex, 2);
  assert.equal(store.getState().doc.cards[0].id, 'card-2');
  assert.equal(store.getState().doc.sessions[0].stageData.cards[0].id, 'card-2');
});

test('exit during fork activation cannot redirect the pending question to the classroom', async context => {
  const { calls } = host(context);
  const store = stepLesson();
  const release = Promise.withResolvers<void>();
  const opening = Promise.withResolvers<void>();
  store.setState({ updateConfigPartial: () => { opening.resolve(); return release.promise; } });
  const pending = store.getState().sendStepFollowup('不要发给课堂');
  await opening.promise;
  assert.notEqual(store.getState().activeSessionId, 'lesson');
  const exiting = store.getState().exitStepMode();
  release.resolve();
  await Promise.all([pending, exiting]);
  assert.equal(store.getState().activeSessionId, 'lesson');
  assert.equal(store.getState().stepMode, false);
  assert.deepEqual(store.getState().chatItems.map(m => m.id), ['class']);
  assert.ok(!calls.some(c => c.cmd === 'run_agent_turn'));
});

test('a late Next saves its snapshot without reopening Step chat after exit', async context => {
  const { handlers } = host(context);
  const store = stepLesson();
  const started = Promise.withResolvers<any>();
  const release = Promise.withResolvers<number>();
  handlers.set('run_agent_turn', args => { started.resolve(args); return release.promise; });
  const sending = store.getState().sendPrompt('下一步', true, null, undefined, undefined, true);
  const args = await started.promise;
  await store.getState().exitStepMode();
  const snapshot = { ...store.getState().doc.steps[1], stepIndex: 3, canvasRev: 3 };
  args.onEvent.onmessage({ type: 'ui-effect', effect: { kind: 'step-committed', snapshot } });
  args.onEvent.onmessage({ type: 'turn-finished', stepCommitted: true, handover: false, lessonCompleted: false });
  release.resolve(2);
  await sending;
  const current = store.getState();
  assert.equal(current.doc.steps.length, 3);
  assert.equal(current.stepMode, false);
  assert.equal(current.doc.sessions[0].viewState.stepMode, false);
  assert.equal(current.activeStepIndex, 3);
});

test('delegated tasks start and reset without a teaching file even with stale stage hints', () => {
  const payload = {
    kind: 'teaching-branch-created', sessionId: 'branch', title: '求逆',
    task: '演示行变换', courseArrangement: '线性代数', initialPrompt: '用交互实验室制作可点击的矩阵求逆演示。',
    targetStage: 'canvas', teachingMode: 'canvas-step', skills: ['mindmap'],
  } as const;
  const branch = buildTeachingBranchSession(payload, 'lesson', 'answer');
  const reset = buildResetTeachingBranch({
    ...branch, activeStage: 'mindmap', teachingMode: 'mindmap-step',
    stageData: { ...branch.stageData!, stageFileActiveIds: { mindmap: 'old' } },
  }, undefined);
  for (const session of [branch, reset]) {
    assert.equal(session.activeStage, 'none');
    assert.equal(session.teachingMode, 'general-chat');
    assert.equal(session.viewState?.branchProduction, 'queued');
    assert.equal(session.viewState?.branchInitialPrompt, payload.initialPrompt);
    assert.deepEqual(session.viewState?.branchSkills ?? [], []);
    assert.deepEqual(session.stageData?.stageFileActiveIds, {});
    assert.deepEqual(collectSessionArtifacts(session), []);
  }
});

for (const autoOpen of [true, false]) {
  test(`session-created alone retains the Rust classroom id and no files (autoOpen=${autoOpen})`, async context => {
    const { handlers, disk } = host(context);
    const store = fixture();
    const prompts = [];
    store.setState({ sendPrompt: async text => prompts.push(text) });
    store.getState().openConciergeSession('concierge-academic');
    handlers.set('run_concierge_turn', args => {
      const emit = args.onEvent.onmessage;
      emit({ type: 'ui-effect', effect: { kind: 'session-created', sessionId: 'sess-rust', title: '消元',
        autoOpen, initialPrompt: '交互实验室演示消元', targetStage: 'math', skills: ['mindmap'] } });
      emit({ type: 'turn-finished' });
    });
    await store.getState().sendConciergePrompt('演示消元');
    await flushDocumentSaves();
    const sessions = disk().sessions.filter(s => s.title === '消元');
    assert.deepEqual(sessions.map(s => s.id), ['sess-rust']);
    assert.equal(sessions[0].activeStage, 'none');
    assert.equal(sessions[0].teachingMode, 'general-chat');
    assert.deepEqual(collectSessionArtifacts(sessions[0]), []);
    assert.equal(store.getState().activeSessionId === 'sess-rust', autoOpen);
    assert.deepEqual(prompts, autoOpen ? ['交互实验室演示消元'] : []);
  });
}

test('a concierge classroom forwards the task without inheriting files or accepting legacy stage hints', async context => {
  const { handlers } = host(context);
  const store = fixture();
  const { doc } = store.getState();
  const initialPrompt = '用交互实验室制作求逆演示，点击按钮后更新矩阵。';
  const stageData = createEmptySessionStageData('new', '求逆');
  delete stageData.mathBoard;
  delete stageData.stageFiles;
  const session = { id: 'new', title: '求逆', teachingMode: 'general-chat', activeStage: 'none', messages: [], stageData };
  let received;
  store.setState({
    doc: { ...doc, stageFiles: [{ id: 'old', kind: 'math' }], mathBoard: { ...doc.mathBoard, objects: [{ id: 'old' }] } },
    sendPrompt: async text => { received = text; },
  });
  store.getState().openConciergeSession('concierge-academic');
  handlers.set('run_concierge_turn', args => {
    const emit = args.onEvent.onmessage;
    emit({ type: 'ui-effect', effect: { kind: 'canvas-mutated', document: { ...doc, sessions: [session, ...doc.sessions] } } });
    emit({ type: 'ui-effect', effect: { kind: 'session-created', sessionId: session.id, title: session.title,
      autoOpen: true, initialPrompt, targetStage: 'canvas', teachingMode: 'canvas-step', skills: ['mindmap'] } });
    emit({ type: 'turn-finished' });
  });
  await store.getState().sendConciergePrompt('演示矩阵求逆');
  const next = store.getState().doc;
  assert.equal(received, initialPrompt);
  assert.equal(next.activeSessionId, session.id);
  assert.equal(next.sessions.filter(s => s.id === session.id).length, 1);
  assert.equal(next.sessions[0].activeStage, 'none');
  assert.deepEqual(next.stageFiles, []);
  assert.deepEqual(next.mathBoard.objects, []);
  assert.deepEqual(collectSessionArtifacts(next.sessions[0]), []);
});

for (const background of [false, true]) {
  test(`late teaching effects cannot launch a stage on a ${background ? 'background' : 'visible'} mainline`, async context => {
    const { handlers, disk } = host(context);
    const store = fixture();
    const { doc } = store.getState();
    const branch = { id: 'child', title: '支线', messages: [], activeStage: 'canvas',
      viewState: { branchParentSessionId: 'lesson', branchKind: 'teaching-task' } };
    const updated = { ...doc, sessions: [...doc.sessions, branch] };
    store.setState({ doc: updated, mainlineHallOpen: false, notebooks: [], mobileSessionPane: 'chat' });
    store.getState().launchStageForSession('mindmap');
    assert.equal(store.getState().doc, updated);
    let sent = 0;
    handlers.set('run_agent_turn', args => {
      sent++;
      if (background) store.setState({ activeSessionId: 'other', chatItems: [] });
      const emit = args.onEvent.onmessage;
      emit({ type: 'ui-effect', effect: { kind: 'open-stage', stage: 'mindmap' } });
      emit({ type: 'tool-finished', outcome: { toolCallId: 'edit', toolName: 'mindmap_upsert_node', content: 'OK', isError: false } });
      emit({ type: 'ui-effect', effect: { kind: 'canvas-mutated', document: {
        ...updated, stageFiles: [{ id: 'forbidden' }], examPapers: [{ id: 'allowed' }],
      } } });
      emit({ type: 'ui-effect', effect: { kind: 'step-committed', snapshot: { stepIndex: 1, focus: {} } } });
      emit({ type: 'turn-finished', stepCommitted: false, handover: false, lessonCompleted: false });
      return 5;
    });
    await store.getState().sendPrompt('下一步', true, null, undefined, undefined, true);
    assert.equal(sent, 0);
    await store.getState().sendPrompt('做一张mindmap，梳理本章所有知识点。');
    await flushDocumentSaves();
    assert.equal(sent, 1);
    const saved = disk();
    assert.equal(store.getState().mobileSessionPane, 'chat');
    assert.ok(!store.getState().stepMode && !store.getState().retryPrompt);
    assert.equal(saved.sessions[0].activeStage, 'none');
    assert.equal(saved.sessions[2].activeStage, 'canvas');
    assert.ok(!saved.sessions[0].messages.some(m => m.launchedStage));
    assert.ok(!saved.stageFiles?.length && !saved.steps.length);
    assert.equal(saved.examPapers[0].id, 'allowed');
  });
}

test('repeated lab upserts refresh the visible preview without redirecting another page',async context=>{
  const { handlers } = host(context);
  const store = fixture();
  const updates = [];
  handlers.set('run_agent_turn',args=>{
    const emit = args.onEvent.onmessage;
    const open = (labId:string)=>{
      emit({type:'ui-effect', effect:{kind:'open-lab',labId}});
      const {viewMode, labSelection} = store.getState();
      updates.push([viewMode, labSelection?.labId, labSelection?.refresh]);
    };
    open('matrix');
    open('matrix');
    open('other');
    store.getState().backFromLab();
    assert.equal(store.getState().viewMode,'session');
    store.setState({viewMode:'exam-bank'});
    open('matrix');
    emit({type:'turn-finished',stepCommitted:false, handover:false, lessonCompleted:false});
    return 1;
  });
  await store.getState().sendPrompt('生成矩阵实验');
  assert.deepEqual(updates, [
    ['lab','matrix',0],['lab','matrix',1],['lab','matrix',1],['exam-bank',undefined,undefined],
  ]);
});

test('background checkpoint follows its notebook, a manual Stop settles tools and prevents recovery', async context => {
  const { handlers, disk } = host(context);
  const first = fixture();
  const started = Promise.withResolvers<any>();
  const release = Promise.withResolvers<number>();
  handlers.set('run_agent_turn', args => { started.resolve(args); return release.promise; });
  const run = first.getState().sendPrompt('继续');
  const args = await started.promise;
  first.setState({ doc: { ...first.getState().doc, id: 'other-book' }, activeSessionId: null });
  args.onEvent.onmessage({ type: 'text-delta', delta: '在后台写入' });
  args.onEvent.onmessage({ type: 'tool-started', id: 'tool1', name: 'read' });
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.equal(disk().sessions[0].messages[1].text, '在后台写入');
  await first.getState().stopGeneration('session:book:lesson');
  release.resolve(2);
  await run;
  const stopped = disk();
  assert.equal(stopped.sessions[0].messages[1].timeline.at(-1).pending, false);
  const reopened = fixture(stopped);
  await reopened.getState().openSession('lesson');
  assert.ok(!reopened.getState().retryPrompt);
});

test('Stop during initial save wins and failed persistence never starts a model request', async context => {
  const { handlers, calls } = host(context);
  const store = fixture();
  const release = Promise.withResolvers<void>();
  handlers.set('save_document', () => release.promise);
  const sending = store.getState().sendPrompt('继续');
  await store.getState().stopGeneration();
  release.resolve();
  await sending;
  assert.ok(!store.getState().isRunning && !store.getState().chatItems.at(-1).turnRecovery);
  await flushDocumentSaves();
  handlers.set('save_document', () => { throw Error('disk full'); });
  context.mock.method(console, 'error', () => {});
  await store.getState().sendPrompt('再试');
  assert.ok(!store.getState().isRunning && store.getState().retryPrompt);
  assert.ok(!calls.some(call => call.cmd === 'run_agent_turn'));
});

test('a committed Step, a different thread or a newer question cannot replay an old Next', async context => {
  const { handlers, disk, calls } = host(context);
  const first = fixture();
  handlers.set('run_agent_turn', () => { throw Error('网络中断'); });
  await first.getState().sendPrompt('下一步', true, null, undefined, undefined, true);
  await flushDocumentSaves();
  const paused = disk();
  const second = fixture(paused);
  await second.getState().openSession('other');
  assert.ok(!second.getState().retryPrompt);
  second.setState({ autoAdvanceStep: true });
  await second.getState().openSession('lesson');
  assert.equal(second.getState().autoAdvanceStep, false);
  const previous = second.getState().retryPrompt;
  assert.equal(previous.label, '继续下一步讲解');
  const committed = structuredClone(paused);
  committed.sessions[0].stageData = { ...createEmptySessionStageData('lesson', '测试'),
    steps: [{ stepIndex: 1, focus: {}, cards: [], edges: [] }] };
  const third = fixture(committed);
  third.setState({ viewMode: 'hub', activeSessionId: null });
  await third.getState().openSession('lesson');
  assert.ok(!third.getState().retryPrompt);
  handlers.set('run_agent_turn', args => {
    args.onEvent.onmessage({ type: 'turn-finished' });
    return 1;
  });
  await second.getState().sendPrompt('新问题');
  await previous.run();
  assert.equal(calls.filter(call => call.cmd === 'run_agent_turn').length, 2);
});

test('explicit notebook initialization can recover, automatic system sync stays silent', async context => {
  const { handlers, disk, calls } = host(context);
  const first = fixture();
  handlers.set('run_concierge_turn', () => { throw Error('断开'); });
  first.setState({ viewMode: 'hub', activeSessionId: null });
  await first.getState().triggerSystemConciergeSync('为首页规划', { openInHub: true, userDisplayText: '初始化' });
  await flushDocumentSaves();
  const second = fixture(disk());
  second.getState().openConciergeSession('concierge-system');
  assert.ok(second.getState().retryPrompt);
  await second.getState().triggerSystemConciergeSync('同步学习进度');
  await flushDocumentSaves();
  assert.equal(calls.filter(call => call.cmd === 'run_concierge_turn').length, 2);
  const third = fixture(disk());
  third.getState().openConciergeSession('concierge-system');
  assert.ok(third.getState().retryPrompt);
  const fresh = fixture();
  await fresh.getState().triggerSystemConciergeSync('同步学习进度');
  await flushDocumentSaves();
  const automatic = fixture(disk());
  automatic.getState().openConciergeSession('concierge-system');
  assert.ok(!automatic.getState().retryPrompt);
});

for (const concierge of [false, true]) {
  const command = concierge ? 'run_concierge_turn' : 'run_agent_turn';
  const rows = doc => concierge ? doc.conciergeSessions.find(thread => thread.id === 'concierge-academic').messages
    : doc.sessions[0].messages;
  const open = async store => {
    if (concierge) {
      store.setState({ viewMode: 'hub', activeSessionId: null });
      store.getState().openConciergeSession('concierge-academic');
    } else await store.getState().openSession('lesson');
  };
  test(command + ' keeps thinking attempts separate across exit, stream error and retry', async context => {
    const { handlers, disk } = host(context);
    const first = fixture();
    if (concierge) await open(first);
    handlers.set(command, args => {
      args.onEvent.onmessage({ type: 'reasoning-delta', delta: '第一段' });
      args.onEvent.onmessage({ type: 'error', message: '离线' });
      return 2;
    });
    if (concierge) await first.getState().sendConciergePrompt('问题');
    else await first.getState().sendPrompt('问题');
    await flushDocumentSaves();
    const interrupted = disk();
    const failed = rows(interrupted)[1];
    assert.deepEqual(failed.timeline.map(entry => entry.kind), ['reasoning', 'failure']);
    failed.timeline.pop();
    delete failed.isError;
    const reopened = fixture(interrupted);
    await open(reopened);
    const contexts = [];
    const snapshots = [];
    handlers.set(command, args => {
      contexts.push(args.retryContext);
      snapshots.push(rows(disk())[1]);
      args.onEvent.onmessage({ type: 'reasoning-delta', delta: '第二段' });
      args.onEvent.onmessage({ type: 'error', message: '网络超时' });
      args.onEvent.onmessage({ type: 'turn-finished' });
      return 3;
    });
    await reopened.getState().retryLastAction();
    await flushDocumentSaves();
    const retry = fixture(disk());
    await open(retry);
    handlers.set(command, args => {
      contexts.push(args.retryContext);
      snapshots.push(rows(disk())[1]);
      args.onEvent.onmessage({ type: 'reasoning-delta', delta: '第三段' });
      args.onEvent.onmessage({ type: 'reasoning-delta', delta: '完成' });
      args.onEvent.onmessage({ type: 'text-delta', delta: '最终' });
      args.onEvent.onmessage({ type: 'retry-reminder', text: '上次回复在思考时中断。' });
      args.onEvent.onmessage({ type: 'text-delta', delta: '正文' });
      args.onEvent.onmessage({ type: 'turn-finished' });
      return 3;
    });
    await retry.getState().retryLastAction();
    await flushDocumentSaves();
    assert.equal(contexts.length, 2);
    for (const [index, payload] of contexts.entries()) {
      const snapshot = snapshots[index];
      assert.equal(snapshot.id, failed.id);
      assert.equal(snapshot.turnRecovery.attemptId, payload.attemptId);
      assert.equal(snapshot.turnRecovery.userMessageId, payload.userMessageId);
      assert.equal(snapshot.turnRecovery.preparedPrompt, '问题');
      assert.deepEqual(snapshot.turnRecovery.thinkingCheckpoint, {
        provider: first.getState().config.provider, model: first.getState().config.model, start: 0,
      });
      assert.deepEqual(snapshot.timeline.at(-2), { kind: 'reasoning', text: index ? '第二段' : '第一段' });
      assert.equal(snapshot.timeline.at(-1).kind, 'failure');
      assert.ok(!('interruptedThinking' in payload));
      assert.equal(payload.partialText, '');
      assert.doesNotMatch(JSON.stringify(payload), /第一段|第二段|网络超时|应用退出/);
    }
    assert.notEqual(contexts[0].attemptId, contexts[1].attemptId);
    const saved = rows(disk());
    assert.equal(saved.length, 2);
    assert.equal(saved[1].id, failed.id);
    assert.equal(saved[1].text, '最终正文');
    assert.equal(saved[1].reasoning, '第一段\n\n第二段\n\n第三段完成');
    assert.deepEqual(saved[1].timeline, [
      { kind: 'reasoning', text: '第一段' }, { kind: 'failure', text: '应用退出，回复中断。' },
      { kind: 'reasoning', text: '第二段' }, { kind: 'failure', text: '网络超时' },
      { kind: 'reasoning', text: '第三段完成' }, { kind: 'text', text: '最终正文' },
    ]);
  });
  test(command + ' saves before launch, restores one interrupted pair and retries in place', async context => {
    const { calls, handlers, disk } = host(context);
    const first = fixture();
    if (concierge) await open(first);
    const image = { mediaType: 'image/png', base64Data: 'YWJj' };
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<number>();
    handlers.set(command, args => {
      args.onEvent.onmessage({ type: 'text-delta', delta: '前半段' });
      args.onEvent.onmessage({ type: 'tool-started', id: 'tool1', name: 'read' });
      started.resolve();
      return release.promise;
    });
    const run = concierge ? first.getState().sendConciergePrompt('问题')
      : first.getState().sendPrompt('问题', false, 4, [image]);
    await started.promise;
    assert.equal(calls[0].cmd, 'save_document');
    const initial = disk();
    assert.equal(rows(initial)[0].text, '问题');
    const ids = rows(initial).map(row => row.id);
    await new Promise(resolve => setTimeout(resolve, 1350));
    await flushDocumentSaves();
    const interrupted = disk();
    assert.equal(rows(interrupted)[1].text, '前半段');
    release.resolve(2);
    await run;
    const emptyRestart = fixture(initial);
    await open(emptyRestart);
    assert.ok(emptyRestart.getState().retryPrompt);
    const reopened = fixture(interrupted);
    await open(reopened);
    await open(reopened);
    assert.equal(calls.filter(call => call.cmd === command).length, 1);
    const assistant = rows(reopened.getState().doc)[1];
    assert.equal(assistant.text, '前半段');
    assert.deepEqual(assistant.timeline.filter(entry => entry.kind === 'failure'), [
      { kind: 'failure', text: '应用退出，回复中断。' },
    ]);
    assert.equal(assistant.timeline.find(entry => entry.kind === 'tool').pending, false);
    handlers.set(command, args => {
      args.onEvent.onmessage({ type: 'tool-started', id: 'tool2', name: 'read' });
      args.onEvent.onmessage({ type: 'tool-finished', outcome: {
        toolCallId: 'tool2', toolName: 'read', content: '资料', isError: false,
      } });
      args.onEvent.onmessage({ type: 'retry-reminder', text: '上次回复中断。' });
      args.onEvent.onmessage({ type: 'text-delta', delta: '后半段' });
      args.onEvent.onmessage({ type: 'turn-finished' });
      return 5;
    });
    await reopened.getState().retryLastAction();
    await flushDocumentSaves();
    const retry = calls.filter(call => call.cmd === command).at(-1).args;
    assert.equal(retry.retry, true);
    assert.equal(retry.assistantMsgId, ids[1]);
    assert.equal(retry.retryContext.partialText, '前半段');
    if (!concierge) {
      assert.deepEqual(retry.images, [image]);
      assert.equal(retry.branchParentStep, 4);
    }
    assert.equal(rows(disk())[1].text, '前半段后半段');
    assert.deepEqual(rows(disk())[1].timeline.map(entry => entry.kind),
      ['text', 'tool', 'failure', 'tool', 'text']);
    assert.deepEqual(rows(disk()).filter(row => row.role !== 'tool').map(row => row.id), ids);
    const done = fixture(disk());
    await open(done);
    assert.ok(!done.getState().retryPrompt);
  });
}
